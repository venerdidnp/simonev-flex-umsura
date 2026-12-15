import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'

import { useAuth } from '../auth/auth-context'
import { ApiError, getErrorMessage } from '../services/api'
import accentIcon from '../assets/icons/accent.svg'
import arrowRightIcon from '../assets/icons/arrow-right.svg'
import emailIcon from '../assets/icons/email.svg'
import eyeIcon from '../assets/icons/eye.svg'
import infoIcon from '../assets/icons/info.svg'
import lockIcon from '../assets/icons/lock.svg'
import shieldCheckIcon from '../assets/icons/shield-check.svg'
import styles from './LoginPage.module.css'

function LoginPage() {
  const { admin, login } = useAuth()
  const [isPasswordVisible, setIsPasswordVisible] = useState(false)
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const navigate = useNavigate()

  useEffect(() => {
    if (admin) {
      navigate('/dashboard', { replace: true })
    }
  }, [admin, navigate])

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setError('')

    if (!username.trim() || !password) {
      setError('Username dan kata sandi wajib diisi.')
      return
    }

    setIsSubmitting(true)
    try {
      await login(username.trim(), password)
      navigate('/dashboard', { replace: true })
    } catch (loginError) {
      if (loginError instanceof ApiError && loginError.status === 423) {
        setError(loginError.message)
      } else if (
        loginError instanceof ApiError &&
        loginError.status === 401
      ) {
        setError('Username atau kata sandi salah.')
      } else {
        setError(getErrorMessage(loginError))
      }
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <div className={styles.page}>
      <main className={styles.card}>
        <section className={styles.left} aria-label="Identitas Program FLEX">
          <div className={styles.accent}>
            <img src={accentIcon} alt="" aria-hidden="true" />
          </div>
          <div className={styles.logo}>
            <img
              src="/logo-umsura-pusba.png"
              alt="Logo UMSURA Pusat Bahasa"
            />
          </div>
          <div className={styles.info}>
            <div className={`${styles.box} ${styles.big}`}>
              <div className={styles.row}>
                <span className={styles.cap}>Evaluasi Terpusat</span>
                <span className={styles.chip}>S1 &rarr; Public Test</span>
              </div>
              <p className={styles.desc}>
                Pantau perkembangan skor Mapping (S1) hingga TOEIC Public Test
                lintas fakultas dan program studi secara akurat.
              </p>
            </div>
            <div className={styles.stats}>
              <div className={styles.box}>
                <div className={styles.stat}>10&ndash;990</div>
                <div className={styles.cap}>Skala Penilaian TOEIC</div>
              </div>
              <div className={styles.box}>
                <div className={styles.stat}>Ekspor PDF</div>
                <div className={styles.cap}>Ekspor Laporan Instan</div>
              </div>
            </div>
          </div>
        </section>

        <section className={styles.right} aria-label="Formulir Masuk Admin">
          <div className={styles.head}>
            <span className={styles.badge}>
              <img src={shieldCheckIcon} alt="" aria-hidden="true" />
              Portal Internal Admin Pusat Bahasa
            </span>
            <h1>
              Sistem Informasi Monitoring
              <br />
              &amp; Evaluasi Program FLEX
            </h1>
            <p className={styles.sub}>
              Masuk menggunakan akun staf Pusat Bahasa untuk mengelola skor dan
              laporan evaluasi mahasiswa.
            </p>
          </div>

          <form
            id="login-form"
            className={styles.form}
            noValidate
            onSubmit={handleSubmit}
          >
            <div className={styles.field}>
              <label htmlFor="username">Email / Username Admin</label>
              <div className={styles.input}>
                <input
                  id="username"
                  name="username"
                  type="text"
                  autoComplete="username"
                  placeholder="Masukkan email atau username admin"
                  value={username}
                  onChange={(event) => setUsername(event.target.value)}
                  required
                />
                <img
                  className={styles.ico}
                  src={emailIcon}
                  alt=""
                  aria-hidden="true"
                />
              </div>
            </div>

            <div className={styles.field}>
              <label htmlFor="password">Kata Sandi</label>
              <div className={styles.input}>
                <input
                  className={styles.pw}
                  id="password"
                  name="password"
                  type={isPasswordVisible ? 'text' : 'password'}
                  autoComplete="current-password"
                  placeholder="Masukkan kata sandi staf"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  required
                />
                <img
                  className={styles.ico}
                  src={lockIcon}
                  alt=""
                  aria-hidden="true"
                />
                <button
                  type="button"
                  className={styles.toggle}
                  aria-label={
                    isPasswordVisible
                      ? 'Sembunyikan kata sandi'
                      : 'Tampilkan kata sandi'
                  }
                  onClick={() => setIsPasswordVisible((visible) => !visible)}
                >
                  <img src={eyeIcon} alt="" aria-hidden="true" />
                </button>
              </div>
            </div>

            {error && (
              <p className={styles.error} role="alert">
                {error}
              </p>
            )}

            <button
              type="submit"
              className={styles.btn}
              disabled={isSubmitting}
              aria-busy={isSubmitting}
            >
              {isSubmitting ? 'Memeriksa akun...' : 'Masuk ke Dashboard'}
              <img src={arrowRightIcon} alt="" aria-hidden="true" />
            </button>
          </form>

          <p className={styles.note}>
            <img src={infoIcon} alt="" aria-hidden="true" />
            <span>
              Rekap PDF untuk Fakultas dan Prodi dapat diekspor langsung setelah
              masuk.
            </span>
          </p>
        </section>
      </main>
    </div>
  )
}

export default LoginPage
