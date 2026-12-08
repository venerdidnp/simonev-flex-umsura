export const CHAT_STORAGE_KEY = 'flex.chat.session.v1'

export function clearChatSession() {
  if (typeof window === 'undefined') return

  try {
    window.sessionStorage.removeItem(CHAT_STORAGE_KEY)
  } catch {
    return
  }
}
