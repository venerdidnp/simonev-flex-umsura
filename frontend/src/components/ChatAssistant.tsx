import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'

import { api, getErrorMessage } from '../services/api'
import type { ChatReference } from '../services/api'
import styles from './ChatAssistant.module.css'
import { CHAT_STORAGE_KEY } from './chatSession'

type Sender = 'user' | 'bot'

type Message = {
  id: number
  sender: Sender
  text: string
  loading?: boolean
  error?: boolean
  references?: ChatReference[]
}

const suggestions = [
  'Rekap Fakultas Teknik',
  'Capaian TOEFL dosen',
  'Kelulusan Office Comm. tendik',
  'Cek aturan aktif',
]

const MAX_STORED_MESSAGES = 24

const initialMessages: Message[] = [
  {
    id: 1,
    sender: 'bot',
    text: 'Halo! Saya Asisten AI FLEX. Tanyakan ringkasan skor mahasiswa, perbandingan, rekap fakultas/prodi, capaian TOEFL dosen, Office Communication tendik, atau aturan yang sedang aktif.',
  },
]

type ChatState = {
  messages: Message[]
  isOpen: boolean
}

function isStoredMessage(value: unknown): value is Message {
  if (!value || typeof value !== 'object') return false

  const message = value as Partial<Message>
  if (
    typeof message.id !== 'number' ||
    (message.sender !== 'user' && message.sender !== 'bot') ||
    typeof message.text !== 'string' ||
    message.loading
  ) {
    return false
  }

  if (message.references !== undefined) {
    if (!Array.isArray(message.references)) return false

    for (const reference of message.references) {
      if (!reference || typeof reference !== 'object') return false
      const item = reference as Partial<ChatReference>
      if (
        typeof item.nim !== 'string' ||
        typeof item.nama !== 'string' ||
        typeof item.label !== 'string'
      ) {
        return false
      }
    }
  }

  return true
}

function loadChatState(): ChatState {
  if (typeof window === 'undefined') {
    return { messages: initialMessages, isOpen: false }
  }

  try {
    const raw = window.sessionStorage.getItem(CHAT_STORAGE_KEY)
    if (!raw) {
      return { messages: initialMessages, isOpen: false }
    }

    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') {
      return { messages: initialMessages, isOpen: false }
    }

    const data = parsed as { messages?: unknown; isOpen?: unknown }
    const messages = Array.isArray(data.messages)
      ? data.messages
          .filter(isStoredMessage)
          .slice(-MAX_STORED_MESSAGES)
      : []

    return {
      messages: messages.length > 0 ? messages : initialMessages,
      isOpen: data.isOpen === true,
    }
  } catch {
    return { messages: initialMessages, isOpen: false }
  }
}

function conversationHistory(messages: Message[]) {
  return messages
    .filter(
      (message) =>
        message.id !== 1 &&
        !message.loading &&
        !message.error &&
        message.text.trim(),
    )
    .slice(-6)
    .map((message) => ({
      role: message.sender === 'user' ? ('user' as const) : ('assistant' as const),
      content: message.text,
    }))
}

function ChatAssistant() {
  const [initialState] = useState(loadChatState)
  const [isOpen, setIsOpen] = useState(initialState.isOpen)
  const [messages, setMessages] = useState<Message[]>(initialState.messages)
  const [input, setInput] = useState('')
  const [isSending, setIsSending] = useState(false)
  const nextId = useRef(
    Math.max(1, ...initialState.messages.map((message) => message.id)) + 1,
  )
  const triggerRef = useRef<HTMLButtonElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const messagesRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (typeof window === 'undefined') return

    try {
      window.sessionStorage.setItem(
        CHAT_STORAGE_KEY,
        JSON.stringify({
          messages: messages
            .filter((message) => !message.loading)
            .slice(-MAX_STORED_MESSAGES),
          isOpen,
        }),
      )
    } catch {
      return
    }
  }, [messages, isOpen])

  const closePanel = () => {
    setIsOpen(false)
    triggerRef.current?.focus()
  }

  useEffect(() => {
    if (!isOpen) return

    const timeout = window.setTimeout(() => {
      inputRef.current?.focus()
    }, 200)

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsOpen(false)
        triggerRef.current?.focus()
      }
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => {
      window.clearTimeout(timeout)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [isOpen])

  useEffect(() => {
    const container = messagesRef.current
    if (container) {
      container.scrollTop = container.scrollHeight
    }
  }, [messages, isOpen])

  const sendMessage = (value: string) => {
    const text = value.trim()
    if (!text || isSending) return

    const userMessage: Message = {
      id: nextId.current++,
      sender: 'user',
      text,
    }
    const pendingMessage: Message = {
      id: nextId.current++,
      sender: 'bot',
      text: '',
      loading: true,
    }

    const history = conversationHistory(messages)
    setMessages((current) => [...current, userMessage, pendingMessage])
    setInput('')
    setIsSending(true)

    api
      .sendChatMessage(text, history)
      .then((response) => {
        setMessages((current) =>
          current.map((message) =>
            message.id === pendingMessage.id
              ? {
                  ...message,
                  text: response.answer,
                  references: response.references,
                  loading: false,
                }
              : message,
          ),
        )
      })
      .catch((error) => {
        setMessages((current) =>
          current.map((message) =>
            message.id === pendingMessage.id
              ? {
                  ...message,
                  text: getErrorMessage(error),
                  error: true,
                  loading: false,
                }
              : message,
          ),
        )
      })
      .finally(() => {
        setIsSending(false)
      })
  }

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    sendMessage(input)
  }

  return (
    <div className={styles.root}>
      <section
        className={`${styles.panel} ${isOpen ? styles.open : ''}`}
        id="flexbot-panel"
        role="dialog"
        aria-label="Asisten AI FLEX"
        aria-hidden={!isOpen}
      >
        <header className={styles.head}>
          <div className={styles.identity}>
            <span className={styles.avatar}>
              <span className={styles.ms}>smart_toy</span>
            </span>
            <div>
              <b>Asisten AI FLEX</b>
              <span className={styles.subtitle}>Siap bantu cek skor &amp; aturan</span>
            </div>
          </div>
          <button
            type="button"
            className={styles.close}
            onClick={closePanel}
            aria-label="Tutup Asisten AI"
          >
            <span className={styles.ms}>close</span>
          </button>
        </header>

        <div
          className={styles.messages}
          ref={messagesRef}
          aria-live="polite"
        >
          {messages.map((message) => (
            <div
              key={message.id}
              className={`${styles.message} ${
                message.sender === 'user' ? styles.user : styles.bot
              } ${message.error ? styles.error : ''}`}
            >
              {message.loading ? (
                <span className={styles.dots} aria-label="Asisten sedang mengetik">
                  <i />
                  <i />
                  <i />
                </span>
              ) : (
                <>
                  <span>{message.text}</span>
                  {message.references && message.references.length > 0 && (
                    <div className={styles.refs}>
                      {message.references.map((reference) => (
                        <span
                          key={reference.nim}
                          className={styles.ref}
                          title={reference.nama}
                        >
                          {reference.label}
                        </span>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
          ))}

          <div className={styles.sugs}>
            {suggestions.map((suggestion) => (
              <button
                key={suggestion}
                type="button"
                className={styles.sug}
                disabled={isSending}
                onClick={() => sendMessage(suggestion)}
              >
                {suggestion}
              </button>
            ))}
          </div>
        </div>

        <form className={styles.form} onSubmit={handleSubmit} autoComplete="off">
          <input
            ref={inputRef}
            id="flexbot-input"
            type="text"
            value={input}
            maxLength={1000}
            onChange={(event) => setInput(event.target.value)}
            placeholder="Tanyakan data Program FLEX..."
            aria-label="Pertanyaan untuk asisten AI"
          />
          <button
            type="submit"
            className={styles.send}
            aria-label="Kirim pertanyaan"
            disabled={isSending || !input.trim()}
          >
            <svg
              aria-hidden="true"
              width="14"
              height="14"
              viewBox="0 0 14 14"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
            >
              <path
                d="M1.75 11.6667V2.33333L12.8333 7L1.75 11.6667ZM2.91667 9.91667L9.82917 7L2.91667 4.08333V6.125L6.41667 7L2.91667 7.875V9.91667Z"
                fill="white"
              />
            </svg>
          </button>
        </form>
      </section>

      <button
        ref={triggerRef}
        type="button"
        className={styles.trigger}
        aria-expanded={isOpen}
        aria-controls="flexbot-panel"
        aria-label="Tanya AI FLEX"
        title="Tanya AI FLEX"
        onClick={() => setIsOpen((current) => !current)}
      >
        <span className={styles.ms} aria-hidden="true">
          smart_toy
        </span>
        <span className={styles.triggerText}>Tanya AI FLEX</span>
      </button>
    </div>
  )
}

export default ChatAssistant
