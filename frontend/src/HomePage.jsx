import homeBg from './assets/Home_page.png'

export default function HomePage({ onEnter }) {
  return (
    <main className="home-screen" style={{ backgroundImage: `url(${homeBg})` }}>
      <div className="home-scrim" aria-hidden="true" />
      <section className="home-content">
        <h1>Orbital Planet Health Monitor</h1>
        <p className="home-subtitle">Pre-visual crop stress detection over Nagpur &amp; Vidarbha</p>
        <button className="enter-button" onClick={onEnter}>Enter <span aria-hidden="true">→</span></button>
      </section>
    </main>
  )
}
