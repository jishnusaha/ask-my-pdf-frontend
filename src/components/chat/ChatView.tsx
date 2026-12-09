'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';
import { CHAT_LIST_LIMIT, MESSAGE_LIST_LIMIT } from '@/constants/chat';
import {
  cancelSpeech,
  isSpeechSupported,
  speak,
  unlockSpeech,
} from '@/lib/speaker';
import { createSpokenAnswer } from '@/lib/spokenAnswer';
import { getErrorMessage } from '@/lib/utils';
import { useAppDispatch } from '@/store';
import {
  api,
  useGetChatListQuery,
  useGetChatMessagesQuery,
} from '@/store/services/api';
import { streamMessage } from '@/store/services/messageStream';
import {
  CHAT_MESSAGE_MODES,
  ChatMessageModeType,
  IChatMessage,
  TURN_STATES,
  TurnStateType,
} from '@/types/chat';
import ChatHeader from './ChatHeader';
import MessageInput from './MessageInput';
import MessageList from './MessageList';
import MicButton from './MicButton';
import ReuploadBar from './ReuploadBar';
import VoiceModeToggle from './VoiceModeToggle';

const statusClass =
  'text-ghost flex flex-1 items-center justify-center text-sm';

type SpokenAnswer = ReturnType<typeof createSpokenAnswer>;

// What the locked text field says, so the user can see why it is locked.
const INPUT_PLACEHOLDERS: Record<TurnStateType, string> = {
  [TURN_STATES.IDLE]: 'Ask a question...',
  [TURN_STATES.RECORDING]: "Listening… tap stop when you're done",
  [TURN_STATES.TRANSCRIBING]: 'Transcribing…',
  [TURN_STATES.ANSWERING]: 'Answering…',
  [TURN_STATES.READING_ALOUD]: 'Reading the answer aloud…',
};
const SPEAKING_PLACEHOLDER = 'Speaking… ask again when it finishes';

// Speech support never changes while the page is open, so there is nothing to
// subscribe to. The server snapshot is false, so the server render and the
// first client render agree.
function subscribeToNothing() {
  return () => {};
}

export default function ChatView({ chatId }: { chatId: number }) {
  // The question being sent. It stays on screen (also after a failure) until
  // the next send, or until the history cache contains the saved copy.
  const [pendingQuestion, setPendingQuestion] = useState<string | null>(null);
  // The answer streamed so far; null until the first token arrives. Dropped on
  // failure, because the backend saves nothing then.
  const [streamedAnswer, setStreamedAnswer] = useState<string | null>(null);
  // Ids of the messages the backend saved for the pending question.
  const [sentMessageIds, setSentMessageIds] = useState<number[] | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);
  // The current question, from the first tap on the mic or on Send until the
  // answer has fully finished (in voice mode, until the last sentence has
  // played). Everything that could start another question is locked until it
  // is IDLE again; MicButton reports the recording and transcribing parts.
  const [turnState, setTurnState] = useState<TurnStateType>(TURN_STATES.IDLE);
  // How the pending question was asked: picks the placeholder while it is
  // answered, and the mic marker on its bubble.
  const [pendingMode, setPendingMode] = useState<ChatMessageModeType | null>(
    null,
  );
  // The spoken answer of the turn in progress, so it can be stopped when the
  // user leaves. Null in text mode and between turns.
  const spokenAnswerRef = useRef<SpokenAnswer | null>(null);
  // Whether questions are sent as voice turns. Resets per chat, because
  // ChatView is keyed by chatId.
  const [isVoiceMode, setIsVoiceMode] = useState(false);
  const dispatch = useAppDispatch();
  const router = useRouter();

  // There is no chat-detail endpoint, so the title comes from the chat list.
  const { title, isChatListLoading } = useGetChatListQuery(
    { limit: CHAT_LIST_LIMIT },
    {
      selectFromResult: ({ data, isLoading }) => ({
        title: data?.results.find(chat => chat.id === chatId)?.title,
        isChatListLoading: isLoading,
      }),
    },
  );
  // Also the cache key that commitSaved patches, so it must stay the same.
  const messagesArgs = { chatId, limit: MESSAGE_LIST_LIMIT };
  const {
    data: messagesResponse,
    error: messagesError,
    isLoading: isMessagesLoading,
  } = useGetChatMessagesQuery(messagesArgs);

  const messages = messagesResponse?.results ?? [];
  // Once the stream is done the saved messages are added to the history cache.
  // Keep the optimistic question and the streamed answer on screen until the
  // history contains the saved messages, so they never disappear before the
  // server copy shows up.
  const isPendingSaved =
    sentMessageIds !== null &&
    sentMessageIds.every(id => messages.some(message => message.id === id));

  // Shows the saved messages (with their citation badges) in the history and
  // hides the streamed bubbles.
  function commitSaved(saved: IChatMessage[]) {
    // Commit the ids first, then patch the cache. RTK Query batches the
    // patch (`queryResultPatched` is auto-batched), so it reaches React a
    // frame later. With the ids already committed, the render that adds the
    // saved messages is the same one that hides the streamed bubbles: no
    // frame shows both, and none shows neither.
    flushSync(() => setSentMessageIds(saved.map(message => message.id)));
    const { patches } = dispatch(
      api.util.updateQueryData('getChatMessages', messagesArgs, draft => {
        const knownIds = new Set(draft.results.map(message => message.id));
        const added = saved.filter(message => !knownIds.has(message.id));
        draft.results.push(...added);
        draft.count += added.length;
      }),
    );
    // No patch means the history had no data yet (its first load is still
    // running and may predate the save), so refetch it instead. It is also
    // empty when the history already had the messages; a refetch is harmless.
    if (patches.length === 0) {
      dispatch(
        api.util.invalidateTags([{ type: 'chat-messages', id: chatId }]),
      );
    }
  }

  async function handleSend(question: string, mode: ChatMessageModeType) {
    setPendingQuestion(question);
    setStreamedAnswer(null);
    setSentMessageIds(null);
    setSendError(null);
    setPendingMode(mode);
    setTurnState(TURN_STATES.ANSWERING);
    // In voice mode the answer is spoken sentence by sentence, and each
    // sentence is typed out on screen while its voice plays; the next one
    // starts when both are done. Without speech support it falls back to
    // showing the tokens as they arrive.
    const spokenAnswer =
      mode === CHAT_MESSAGE_MODES.VOICE && isSpeechSupported()
        ? createSpokenAnswer({
            speak,
            cancel: cancelSpeech,
            onReveal: text => setStreamedAnswer(prev => (prev ?? '') + text),
          })
        : null;
    spokenAnswerRef.current = spokenAnswer;
    // Before the first await, so a Send tap counts as the gesture iOS needs.
    if (spokenAnswer) unlockSpeech();
    try {
      const saved = await streamMessage({
        chatId,
        question,
        mode,
        onToken: delta =>
          spokenAnswer
            ? spokenAnswer.addText(delta)
            : setStreamedAnswer(prev => (prev ?? '') + delta),
      });
      // The turn ends here, not in a `finally`: in voice mode it stays
      // ANSWERING while the answer is still playing, which keeps Send, the
      // text field, the mic and the mode toggle locked.
      const endTurn = () => {
        commitSaved(saved);
        if (spokenAnswerRef.current === spokenAnswer) {
          spokenAnswerRef.current = null;
        }
        setTurnState(TURN_STATES.IDLE);
      };
      // Voice: the saved answer replaces the subtitles only after the last
      // sentence has played (or the spoken answer was cancelled because the
      // user left, then at once). Text: right away.
      if (spokenAnswer) spokenAnswer.finish(endTurn);
      else endTurn();
    } catch (e) {
      // Nothing was saved, so the partial answer must not stay as if it were,
      // and the voice must stop saying it.
      spokenAnswer?.cancel();
      if (spokenAnswerRef.current === spokenAnswer) {
        spokenAnswerRef.current = null;
      }
      setStreamedAnswer(null);
      setSendError(getErrorMessage(e));
      setTurnState(TURN_STATES.IDLE);
    }
  }

  // Replays a saved answer. It reuses the spoken-answer machinery (sentences,
  // speech cleaning, watchdog, cancel on leave) without `onReveal`, since the
  // answer is already on screen: nothing is typed, so each sentence follows the
  // voice at its own pace. It reads the raw saved text, not content_html.
  // speak() runs inside this click, which iOS needs.
  function handleReadAloud(content: string) {
    if (turnState !== TURN_STATES.IDLE) return;
    unlockSpeech();
    const spokenAnswer = createSpokenAnswer({
      speak,
      cancel: cancelSpeech,
    });
    spokenAnswerRef.current = spokenAnswer;
    setTurnState(TURN_STATES.READING_ALOUD);
    spokenAnswer.addText(content);
    spokenAnswer.finish(() => {
      if (spokenAnswerRef.current === spokenAnswer) {
        spokenAnswerRef.current = null;
      }
      setTurnState(TURN_STATES.IDLE);
    });
  }

  const isChatMissing =
    !!messagesError &&
    !messagesResponse &&
    'status' in messagesError &&
    messagesError.status === 404;
  const loadError = isChatMissing
    ? 'Chat not found.'
    : messagesError && !messagesResponse
      ? 'Could not load messages.'
      : null;

  // A chat that doesn't exist has nothing to show, so send the user to the
  // upload page to start a new one. `replace` keeps the dead URL out of the
  // history. Effects don't run while Activity hides this route, so this only
  // fires while the chat page is on screen.
  useEffect(() => {
    if (isChatMissing) router.replace('/');
  }, [isChatMissing, router]);

  // Runs when ChatView unmounts (another chat: it is keyed by chatId) and when
  // Activity hides this route (the upload page): the voice must stop and stay
  // stopped. The stream is deliberately not aborted (2026-11-02 decision), so
  // the cancelled spoken answer ignores the tokens still arriving, and
  // finish() commits the saved answer as soon as `done` arrives, ready for when
  // the user comes back.
  useEffect(() => () => spokenAnswerRef.current?.cancel(), []);

  const isAnswering = turnState === TURN_STATES.ANSWERING;
  // Everything that could start another question: the text field, Send, the
  // voice mode toggle and the read-aloud buttons. (The mic is locked only
  // while something is playing, because during recording it is the stop
  // button.)
  const isLocked = turnState !== TURN_STATES.IDLE;
  const isMicLocked = isAnswering || turnState === TURN_STATES.READING_ALOUD;
  const canReadAloud = useSyncExternalStore(
    subscribeToNothing,
    isSpeechSupported,
    () => false,
  );
  const inputPlaceholder =
    isAnswering &&
    pendingMode === CHAT_MESSAGE_MODES.VOICE &&
    isSpeechSupported()
      ? SPEAKING_PLACEHOLDER
      : INPUT_PLACEHOLDERS[turnState];

  return (
    <div className="flex flex-1 flex-col overflow-hidden">
      <ChatHeader title={isChatListLoading ? null : (title ?? 'Chat')}>
        {/* Locked during a turn, so its mode can't change mid-answer. */}
        <VoiceModeToggle
          checked={isVoiceMode}
          onChange={setIsVoiceMode}
          disabled={isLocked}
        />
      </ChatHeader>
      <ReuploadBar chatId={chatId} />
      {loadError ? (
        <div className={statusClass}>{loadError}</div>
      ) : (
        <MessageList
          messages={messages}
          isLoading={isMessagesLoading}
          pendingQuestion={isPendingSaved ? null : pendingQuestion}
          pendingMode={pendingMode}
          streamingAnswer={isPendingSaved ? null : streamedAnswer}
          // Also while the saved messages are on their way into the history,
          // so an answer that arrives without tokens leaves no empty frame. In
          // voice mode streamedAnswer stays null until the first sentence
          // starts typing (with its voice), so the dots last until then.
          isThinking={
            (isAnswering || (sentMessageIds !== null && !isPendingSaved)) &&
            streamedAnswer === null
          }
          error={sendError}
          onReadAloud={canReadAloud ? handleReadAloud : undefined}
          isReadAloudDisabled={isLocked}
        />
      )}
      <MessageInput
        onSend={question =>
          handleSend(
            question,
            isVoiceMode ? CHAT_MESSAGE_MODES.VOICE : CHAT_MESSAGE_MODES.TEXT,
          )
        }
        disabled={isLocked}
        placeholder={inputPlaceholder}
      >
        {isVoiceMode && (
          <MicButton
            chatId={chatId}
            disabled={isMicLocked}
            onTranscribed={text => handleSend(text, CHAT_MESSAGE_MODES.VOICE)}
            onTurnStateChange={setTurnState}
          />
        )}
      </MessageInput>
    </div>
  );
}
