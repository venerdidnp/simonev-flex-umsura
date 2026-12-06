import { useState } from 'react'
import type { FormEvent } from 'react'

import accentIcon from '../assets/icons/accent.svg'
import arrowRightIcon from '../assets/icons/arrow-right.svg'
import emailIcon from '../assets/icons/email.svg'
import eyeIcon from '../assets/icons/eye.svg'
import infoIcon from '../assets/icons/info.svg'
import lockIcon from '../assets/icons/lock.svg'
import shieldCheckIcon from '../assets/icons/shield-check.svg'
import './LoginPage.css'

function LoginPage() {
  const [isPasswordVisible, setIsPasswordVisible] = useState(false)

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
  }

  return (
    <div className="login-page">
      <main className="card">
        <section className="left" aria-label="Identitas Program FLEX">
          <div className="accent">
            <img src={accentIcon} alt="" aria-hidden="true" />
          </div>
          <div className="logo">
            <img
              src="/logo-umsura-pusba.png"
              alt="Logo UMSURA Pusat Bahasa"
            />
          </div>
          <div className="info">
            <div className="box big">
              <div className="row">
                <span className="cap">Evaluasi Terpusat</span>
                <span className="chip">S1 &rarr; S5</span>
              </div>
              <p className="desc">
                Pantau perkembangan skor Mapping (S1) hingga TOEIC Asli (S5)
                lintas fakultas dan program studi secara akurat.
              </p>
            </div>
            <div className="stats">
              <div className="box">
                <div className="stat">10&ndash;990</div>
                <div className="cap">Skala Penilaian TOEIC</div>
              </div>
              <div className="box">
                <div className="stat">Ekspor PDF</div>
                <div className="cap">Ekspor Laporan Instan</div>
              </div>
            </div>
          </div>
        </section>

        <section className="right" aria-label="Formulir Masuk Admin">
          <div className="head">
            <span className="badge">
              <img src={shieldCheckIcon} alt="" aria-hidden="true" />
              Portal Internal Admin Pusat Bahasa
            </span>
            <h1>
              Sistem Informasi Monitoring
              <br />
              &amp; Evaluasi Program FLEX
            </h1>
            <p className="sub">
              Masuk menggunakan akun staf Pusat Bahasa untuk mengelola skor dan
              laporan evaluasi mahasiswa.
            </p>
          </div>

          <form id="login-form" className="login-form" noValidate onSubmit={handleSubmit}>
            <div className="field">
              <label htmlFor="email">Email Staf</label>
              <div className="input">
                <input
                  id="email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  placeholder="admin.pusatbahasa@universitas.ac.id"
                  required
                />
                <img className="ico" src={emailIcon} alt="" aria-hidden="true" />
              </div>
            </div>

            <div className="field">
              <label htmlFor="password">Kata Sandi</label>
              <div className="input">
                <input
                  className="pw"
                  id="password"
                  name="password"
                  type={isPasswordVisible ? 'text' : 'password'}
                  autoComplete="current-password"
                  placeholder="Masukkan kata sandi staf"
                  required
                />
                <img className="ico" src={lockIcon} alt="" aria-hidden="true" />
                <button
                  type="button"
                  className="toggle"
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

            <button type="submit" className="btn">
              Masuk ke Dashboard
              <img src={arrowRightIcon} alt="" aria-hidden="true" />
            </button>
          </form>

          <p className="note">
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
