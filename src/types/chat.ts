export type ChatMessageRoleType = 'user' | 'assistant';

// Runtime values for the mode, so code can write CHAT_MESSAGE_MODES.VOICE
// instead of a raw string. The type is derived from it: 'text' | 'voice'.
export const CHAT_MESSAGE_MODES = {
  TEXT: 'text',
  VOICE: 'voice',
} as const;

export type ChatMessageModeType =
  (typeof CHAT_MESSAGE_MODES)[keyof typeof CHAT_MESSAGE_MODES];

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
