'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { MAX_RECORDING_SECONDS } from '@/constants/chat';
import { unlockSpeech } from '@/lib/speaker';
import { getErrorMessage } from '@/lib/utils';
import { useTranscribeAudioMutation } from '@/store/services/api';
import {
  IRecordedAudio,
  RECORDING_EXTENSIONS,
  RecordingExtensionType,
} from '@/types/chat';

interface MicButtonProps {
  chatId: number;
  disabled?: boolean;
  // Called with the transcribed question once the server has heard something.
  onTranscribed: (text: string) => void;
}

// Local state of the button, same style as CHAT_MESSAGE_MODES.
const MIC_STATUSES = {
  IDLE: 'idle',
  STARTING: 'starting',
  RECORDING: 'recording',
  TRANSCRIBING: 'transcribing',
} as const;

type MicStatusType = (typeof MIC_STATUSES)[keyof typeof MIC_STATUSES];

// Tried in order. There is deliberately no fallback to the browser default
// type: the backend validates the file extension, so it must be one of these.
const RECORDING_FORMATS: {
  mimeType: string;
  extension: RecordingExtensionType;
}[] = [
  { mimeType: 'audio/webm;codecs=opus', extension: RECORDING_EXTENSIONS.WEBM },
  { mimeType: 'audio/mp4', extension: RECORDING_EXTENSIONS.MP4 },
];

const UNSUPPORTED_MESSAGE = "Recording isn't supported in this browser.";
const INSECURE_MESSAGE =
  'The microphone needs a secure page (https or localhost).';
const BLOCKED_MESSAGE =
  "Microphone access is blocked. Allow it in your browser's site settings.";
const NO_MIC_MESSAGE = 'No microphone was found.';
const START_FAILED_MESSAGE = 'Could not start the microphone.';
const EMPTY_MESSAGE = 'Nothing was recorded, try again.';
const NOT_HEARD_MESSAGE = "I didn't catch that, try again.";

// How often the timer re-reads the clock. Elapsed time comes from timestamps,
// not from counting ticks, so a throttled background tab can't make it drift.
const TIMER_INTERVAL_MS = 250;

function pickFormat() {
  if (typeof MediaRecorder === 'undefined') return undefined;
  return RECORDING_FORMATS.find(format =>
    MediaRecorder.isTypeSupported(format.mimeType),
  );
}

function getMicErrorMessage(e: unknown) {
  const name = e instanceof DOMException ? e.name : '';
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return BLOCKED_MESSAGE;
  }
  if (name === 'NotFoundError') return NO_MIC_MESSAGE;
  return START_FAILED_MESSAGE;
}

// Seconds as m:ss.
function formatTime(totalSeconds: number) {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = String(totalSeconds % 60).padStart(2, '0');
  return `${minutes}:${seconds}`;
}

// A 400 means the server rejected the file itself, so sending it again
// can't succeed.
function isBadRequest(e: unknown) {
  return (
    typeof e === 'object' &&
    e !== null &&
    'status' in e &&
    (e as { status: unknown }).status === 400
  );
}

export default function MicButton({
  chatId,
  disabled = false,
  onTranscribed,
}: MicButtonProps) {
  const [status, setStatus] = useState<MicStatusType>(MIC_STATUSES.IDLE);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [error, setError] = useState<string | null>(null);
  // The recording whose upload failed, kept for Try again until it succeeds.
  const [failedRecording, setFailedRecording] = useState<IRecordedAudio | null>(
    null,
  );
  const [transcribeAudio] = useTranscribeAudioMutation();
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  // Bumped when the component is torn down, so a start that was still waiting
  // for the permission prompt, or an upload still in flight, can tell it was
  // abandoned.
  const sessionRef = useRef(0);

  // Ends the timer and releases the mic, so the browser's mic indicator
  // turns off.
  const releaseMic = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    streamRef.current?.getTracks().forEach(track => track.stop());
    streamRef.current = null;
  }, []);

  // Runs on unmount and when Next's Activity hides the route. A recording in
  // progress is discarded: its handlers are detached so nothing is stored.
  useEffect(() => {
    return () => {
      sessionRef.current += 1;
      const recorder = recorderRef.current;
      recorderRef.current = null;
      if (recorder) {
        recorder.ondataavailable = null;
        recorder.onstop = null;
        if (recorder.state !== 'inactive') recorder.stop();
      }
      chunksRef.current = [];
      releaseMic();
      setStatus(MIC_STATUSES.IDLE);
    };
  }, [releaseMic]);

  function stopRecording() {
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== 'inactive') recorder.stop();
  }

  // Uploads one recording and hands the transcribed question to the parent.
  async function sendRecording(recording: IRecordedAudio) {
    const session = sessionRef.current;
    setStatus(MIC_STATUSES.TRANSCRIBING);
    setError(null);

    const data = new FormData();
    data.append('audio', recording.blob, `audio.${recording.extension}`);

    let text: string;
    try {
      ({ text } = await transcribeAudio({ chatId, data }).unwrap());
    } catch (e) {
      // Torn down while waiting: the result belongs to nobody.
      if (session !== sessionRef.current) return;
      setError(getErrorMessage(e));
      setFailedRecording(isBadRequest(e) ? null : recording);
      setStatus(MIC_STATUSES.IDLE);
      return;
    }
    if (session !== sessionRef.current) return;

    setFailedRecording(null);
    setStatus(MIC_STATUSES.IDLE);
    const question = text.trim();
    if (!question) {
      setError(NOT_HEARD_MESSAGE);
      return;
    }
    onTranscribed(question);
  }

  async function startRecording() {
    // The spoken question reaches handleSend only after the transcribe await,
    // which iOS does not count as a tap. So unlock speech here, synchronously
    // inside this tap, to let the answer be spoken later.
    unlockSpeech();
    setError(null);
    setFailedRecording(null);
    const format = pickFormat();
    if (!format) {
      setError(UNSUPPORTED_MESSAGE);
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setError(INSECURE_MESSAGE);
      return;
    }

    const session = sessionRef.current;
    setStatus(MIC_STATUSES.STARTING);
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
    } catch (e) {
      if (session !== sessionRef.current) return;
      setError(getMicErrorMessage(e));
      setStatus(MIC_STATUSES.IDLE);
      return;
    }
    // Torn down while the permission prompt was open: don't keep the mic.
    if (session !== sessionRef.current) {
      stream.getTracks().forEach(track => track.stop());
      return;
    }

    streamRef.current = stream;
    chunksRef.current = [];
    try {
      const recorder = new MediaRecorder(stream, {
        mimeType: format.mimeType,
      });
      recorder.ondataavailable = event => {
        if (event.data.size > 0) chunksRef.current.push(event.data);
      };
      recorder.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: format.mimeType });
        recorderRef.current = null;
        chunksRef.current = [];
        releaseMic();
        setStatus(MIC_STATUSES.IDLE);
        if (blob.size === 0) {
          setError(EMPTY_MESSAGE);
          return;
        }
        sendRecording({ blob, extension: format.extension });
      };
      recorderRef.current = recorder;
      // No timeslice: the browser hands over one complete file on stop.
      recorder.start();
    } catch {
      recorderRef.current = null;
      releaseMic();
      setError(START_FAILED_MESSAGE);
      setStatus(MIC_STATUSES.IDLE);
      return;
    }

    const startedAt = Date.now();
    setElapsedSeconds(0);
    setStatus(MIC_STATUSES.RECORDING);
    timerRef.current = window.setInterval(() => {
      const elapsedMs = Date.now() - startedAt;
      setElapsedSeconds(
        Math.min(Math.floor(elapsedMs / 1000), MAX_RECORDING_SECONDS),
      );
      if (elapsedMs >= MAX_RECORDING_SECONDS * 1000) stopRecording();
    }, TIMER_INTERVAL_MS);
  }

  const isRecording = status === MIC_STATUSES.RECORDING;
  const isTranscribing = status === MIC_STATUSES.TRANSCRIBING;
  // The user must always be able to stop, so only the other states lock.
  const isDisabled =
    status === MIC_STATUSES.STARTING ||
    isTranscribing ||
    (disabled && !isRecording);

  return (
    <div className="relative flex shrink-0">
      {/* Above the input row, so the row's height never changes. */}
      {(isRecording || isTranscribing || error) && (
        <div className="bg-surface absolute bottom-full left-0 mb-2 flex w-max max-w-sm flex-col gap-1.5 rounded-[10px] px-3 py-2 text-xs">
          {isRecording && (
            <span className="text-muted">
              {formatTime(elapsedSeconds)} / {formatTime(MAX_RECORDING_SECONDS)}
            </span>
          )}
          {isTranscribing && <span className="text-muted">Transcribing…</span>}
          {error && (
            <span role="alert" className="text-error">
              {error}
            </span>
          )}
          {failedRecording && status === MIC_STATUSES.IDLE && (
            <button
              type="button"
              onClick={() => sendRecording(failedRecording)}
              disabled={disabled}
              className="text-accent enabled:hover:text-accent-hover cursor-pointer self-start disabled:cursor-not-allowed disabled:opacity-60"
            >
              Try again
            </button>
          )}
        </div>
      )}
      <button
        type="button"
        onClick={isRecording ? stopRecording : startRecording}
        disabled={isDisabled}
        aria-label={isRecording ? 'Stop recording' : 'Start recording'}
        // 46px is the input row's height: py-3 + text-sm line height + border.
        className={`flex size-[46px] cursor-pointer items-center justify-center rounded-full text-white disabled:cursor-not-allowed disabled:opacity-60 ${
          isRecording
            ? 'bg-error'
            : 'bg-surface enabled:hover:bg-surface-hover border-border-strong border'
        }`}
      >
        {isRecording ? (
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            fill="currentColor"
            className="size-4"
          >
            <rect x="5" y="5" width="14" height="14" rx="2" />
          </svg>
        ) : (
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="size-5"
          >
            <rect x="9" y="3" width="6" height="12" rx="3" />
            <path d="M5 11a7 7 0 0 0 14 0" />
            <path d="M12 18v3" />
          </svg>
        )}
      </button>
    </div>
  );
}
