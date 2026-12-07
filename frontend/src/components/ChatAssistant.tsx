import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'

import styles from './ChatAssistant.module.css'

type Sender = 'user' | 'bot'

type Message = {
  id: number
  sender: Sender
  text: string
  loading?: boolean
}

const suggestions = ['Rekap Fakultas Teknik', 'Cek aturan aktif']

const initialMessages: Message[] = [
  {
    id: 1,
    sender: 'bot',
    text: 'Halo! Saya Asisten AI FLEX. Saat ini tampilan chatbot masih mode demo; integrasi data Groq akan diaktifkan berikutnya.',
  },
]

function demoAnswer(question: string): Promise<string> {
  return new Promise((resolve) => {
    window.setTimeout(() => {
      const normalized = question.toLowerCase()

      if (normalized.includes('aturan')) {
        resolve(
          'Aturan FLEX yang aktif bisa dilihat di menu Aturan. Integrasi AI ke data belum diaktifkan, jadi sementara gunakan halaman tersebut untuk detail parameter.',
        )
        return
      }

      if (normalized.includes('teknik')) {
        resolve(
          'Rekap per fakultas tersedia di Dashboard dan halaman Cari Mahasiswa. Integrasi AI ke data belum diaktifkan, jadi angka resmi tetap mengikuti halaman tersebut.',
        )
        return
      }

      resolve(
        'Mode demo aktif. Integrasi Asisten AI ke data FLEX belum diaktifkan; untuk sementara gunakan Dashboard, Cari Mahasiswa, dan menu Aturan.',
      )
    }, 700)
  })
}

function ChatAssistant() {
  const [isOpen, setIsOpen] = useState(false)
  const [messages, setMessages] = useState<Message[]>(initialMessages)
  const [input, setInput] = useState('')
  const [isSending, setIsSending] = useState(false)
  const nextId = useRef(2)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const messagesRef = useRef<HTMLDivElement>(null)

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

    setMessages((current) => [...current, userMessage, pendingMessage])
    setInput('')
    setIsSending(true)

    demoAnswer(text)
      .then((answer) => {
        setMessages((current) =>
          current.map((message) =>
            message.id === pendingMessage.id
              ? { ...message, text: answer, loading: false }
              : message,
          ),
        )
      })
      .catch(() => {
        setMessages((current) =>
          current.map((message) =>
            message.id === pendingMessage.id
              ? {
                  ...message,
                  text: 'Terjadi kesalahan. Coba lagi.',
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
              }`}
            >
              {message.loading ? (
                <span className={styles.dots} aria-label="Asisten sedang mengetik">
                  <i />
                  <i />
                  <i />
                </span>
              ) : (
                message.text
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
        onClick={() => setIsOpen((current) => !current)}
      >
        <span className={styles.ms}>smart_toy</span>
        Tanya AI FLEX
      </button>
    </div>
  )
}

export default ChatAssistant
