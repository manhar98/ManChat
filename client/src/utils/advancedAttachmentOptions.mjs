// Keep in sync with the current normalMediaApi validator. Do not widen media
// acceptance until both the server guards and client upload path are ready.
export const attachmentFiles = Object.freeze([
  Object.freeze({id:"document", title:"Document", detail:"PDF, Word, Excel", symbol:"📄", accept:".pdf,.docx,.xlsx"}),
  Object.freeze({id:"media", title:"Photos & videos", detail:"Gallery & files", symbol:"🖼️", accept:"image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm"}),
  Object.freeze({id:"camera", title:"Camera", detail:"Take a photo", symbol:"📷", accept:"image/*", capture:"environment"}),
  Object.freeze({id:"audio", title:"Audio", detail:"MP3 or WAV", symbol:"🎧", accept:".mp3,.wav,audio/mpeg,audio/mp3,audio/wav,audio/x-wav"}),
]);
export const plannedAttachments = Object.freeze([
  // Contact uses its own picker.
  // Poll has a dedicated composer.
  // Event uses its own picker.
  // Sticker has a photo editor.
  // Location uses its own picker.
]);
