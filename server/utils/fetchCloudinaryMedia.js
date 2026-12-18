const cloudinary = require('../config/cloudinary');

// Keep GIFs animated, and never modify video, audio or document files.
async function fetchCloudinaryMedia(attachment, previewSize = 0) {
  const options = {
    resource_type: attachment.resourceType || 'image',
    type: 'authenticated', sign_url: true, secure: true,
  };
  if (options.resource_type !== 'raw' && attachment.format) options.format = attachment.format;
  const allowedPreview = [160, 1080].includes(previewSize) && options.resource_type === 'image' &&
    ['jpg','jpeg','png','webp'].includes(String(attachment.format || '').toLowerCase());
  if (allowedPreview) {
    try {
      const previewUrl = cloudinary.url(attachment.publicId, {
        ...options, format: 'webp',
        transformation: [{width:previewSize,height:previewSize,crop:'limit',quality:'auto:good'}],
      });
      const preview = await fetch(previewUrl, {redirect:'error',signal:AbortSignal.timeout(8000)});
      if (preview.ok && (preview.headers.get('content-type') || '').split(';')[0].trim().toLowerCase() === 'image/webp') return preview;
      await preview.body?.cancel();
    } catch (error) {
      // A restricted transformation or slow first derivation must not break photo display.
    }
  }
  return fetch(cloudinary.url(attachment.publicId, options), {redirect:'error',signal:AbortSignal.timeout(30000)});
}

async function readBoundedMedia(response, maxBytes = 10 * 1024 * 1024) {
  const declared = Number(response.headers?.get?.('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) {
    await response.body?.cancel?.();
    throw Object.assign(new Error('Media exceeds download limit'), { statusCode: 502 });
  }
  if (!response.body?.getReader) {
    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.byteLength > maxBytes) {
      throw Object.assign(new Error('Media exceeds download limit'), { statusCode: 502 });
    }
    return buffer;
  }
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw Object.assign(new Error('Media exceeds download limit'), { statusCode: 502 });
      }
      chunks.push(Buffer.from(value));
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks, total);
}

fetchCloudinaryMedia.readBoundedMedia = readBoundedMedia;
module.exports = fetchCloudinaryMedia;
