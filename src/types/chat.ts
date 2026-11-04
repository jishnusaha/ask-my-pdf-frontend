export type ChatMessageRoleType = 'user' | 'assistant';

// Runtime values for the mode, so code can write CHAT_MESSAGE_MODES.VOICE
// instead of a raw string. The type is derived from it: 'text' | 'voice'.
export const CHAT_MESSAGE_MODES = {
  TEXT: 'text',
  VOICE: 'voice',
} as const;

export type ChatMessageModeType =
  (typeof CHAT_MESSAGE_MODES)[keyof typeof CHAT_MESSAGE_MODES];

// Where the current question stands, from the moment it starts (recording,
// transcribing, answering) until the answer has fully finished. Everything
// that could start another question is locked unless it is IDLE.
export const TURN_STATES = {
  IDLE: 'idle',
  RECORDING: 'recording',
  TRANSCRIBING: 'transcribing',
  ANSWERING: 'answering',
  // A saved answer being replayed with the read-aloud button.
  READING_ALOUD: 'reading_aloud',
} as const;

export type TurnStateType = (typeof TURN_STATES)[keyof typeof TURN_STATES];

// Extensions the transcribe endpoint accepts that the browser can record.
export const RECORDING_EXTENSIONS = { WEBM: 'webm', MP4: 'mp4' } as const;

export type RecordingExtensionType =
  (typeof RECORDING_EXTENSIONS)[keyof typeof RECORDING_EXTENSIONS];

// One finished recording; F3 builds the upload filename from the extension.
export interface IRecordedAudio {
  blob: Blob;
  extension: RecordingExtensionType;
}

// Response of the transcribe endpoint; `text` is "" when nothing was said.
export interface ITranscribeResponse {
  text: string;
}

export interface IChat {
  id: number;
  title: string;
  created_at: string;
}

export interface IChatMessage {
  id: number;
  role: ChatMessageRoleType;
  // Whether voice mode was on for the turn; set on both its question and answer.
  mode: ChatMessageModeType;
  content: string;
  content_html: string | null;
  created_at: string;
}

// Payload of the `token` event of the message stream.
export interface IMessageStreamToken {
  delta: string;
}

// Payload of the `error` event of the message stream.
export interface IMessageStreamError {
  detail: string;
}

export interface IDocumentChunk {
  id: number;
  content: string;
  page_number: number;
  chunk_index: number;
  content_hash: string;
}
