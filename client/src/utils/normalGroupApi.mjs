const validId = value => typeof value === 'string' && /^[a-f0-9]{24}$/i.test(value);
const EMOJIS = Object.freeze(['👍','❤️','😂','😮','😢','🙏']);
export {EMOJIS};
export function groupActionRequest(groupId, action, {messageId, text, replyTo, emoji} = {}) {
  if (!validId(groupId)) throw new Error('Invalid group ID');
  const base = `/api/groups/${groupId}`;
  if (action === 'send' || action === 'edit') {
    if (typeof text !== 'string' || !text.trim() || text.trim().length > 5000) throw new Error('Enter a message (maximum 5000 characters)');
  }
  if (action === 'send') {
    if (replyTo != null && !validId(replyTo)) throw new Error('Invalid reply');
    return {path:`${base}/normal/messages`,method:'POST',body:{mode:'normal',text:text.trim(),...(replyTo ? {replyTo} : {})}};
  }
  if (!validId(messageId)) throw new Error('Invalid message ID');
  if (action === 'edit') return {path:`${base}/normal/messages/${messageId}/edit`,method:'PATCH',body:{mode:'normal',text:text.trim()}};
  if (action === 'reaction') {
    if (!EMOJIS.includes(emoji)) throw new Error('Invalid reaction');
    return {path:`${base}/normal/messages/${messageId}/reaction`,method:'PATCH',body:{mode:'normal',emoji}};
  }
  if (['delete-for-me','delete-for-everyone'].includes(action)) return {path:`${base}/messages/${messageId}/${action}`,method:'PATCH'};
  throw new Error('Unsupported group action');
}
