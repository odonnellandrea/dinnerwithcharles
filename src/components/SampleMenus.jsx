import React, { useEffect } from 'react'
import { SAMPLE_MENUS } from '../data/sampleMenus'
import '../styles/landing.css'

// dinnerwithcharles.com/sample-menus: a few past weeks, so anyone can see what the Weekly Kitchen cooks.
// No sign-in. The live week for customers stays at /menu.
export default function SampleMenus() {
  useEffect(() => {
    const prevTitle = document.title
    const meta = document.querySelector('meta[name="description"]'); const prevDesc = meta?.getAttribute('content')
    document.title = 'Sample Menus | Dinner with Charles'
    meta?.setAttribute('content', 'A few past weeks from the Weekly Kitchen: three entrées and two sides a week, cooked from scratch and delivered Monday in Manhattan.')
    window.scrollTo(0, 0)
    return () => { document.title = prevTitle; if (prevDesc != null) meta?.setAttribute('content', prevDesc) }
  }, [])

  return (
    <div className="landing menus">
      <header className="landing-header">
        <div className="landing-wrap">
          <a href="/" className="landing-logo" aria-label="Dinner with Charles home"><img src="/Gold Horizontal Logo.png" alt="Dinner with Charles" /></a>
          <div className="landing-header-actions">
            <a className="landing-link" href="/">Home</a>
            <a className="landing-link" href="/gift">Gift a package</a>
          </div>
        </div>
      </header>

      <section className="gift-hero">
        <div className="landing-wrap">
          <p className="landing-eyebrow">Sample menus</p>
          <h1>A taste of the Weekly Kitchen.</h1>
          <p>Every week we write a new menu of five entrées and three sides, and each household picks three and two. Here are a few weeks our families loved, exactly as they were served.</p>
          <p className="gift-delivery-line">Cooked from scratch. Delivered Monday anywhere in Manhattan.</p>
          <nav className="menus-jump" aria-label="Menus on this page">
            {SAMPLE_MENUS.map(m => <a key={m.slug} href={`#${m.slug}`}>{m.title}</a>)}
          </nav>
        </div>
      </section>

      <section className="menus-list">
        <div className="landing-wrap">
          {SAMPLE_MENUS.map(m => (
            <article key={m.slug} id={m.slug} className="menus-week">
              <p className="landing-eyebrow">{m.when}</p>
              <h2>{m.title}</h2>
              <p className="menus-intro">{m.intro}</p>
              <h3>Entrées <span>pick three</span></h3>
              <ul>
                {m.entrees.map(d => (
                  <li key={d.name}>
                    <strong>{d.name}</strong>
                    {d.sides && <em>{d.sides}</em>}
                    <p>{d.description}</p>
                  </li>
                ))}
              </ul>
              <h3>Sides <span>pick two</span></h3>
              <ul>
                {m.sides.map(d => (
                  <li key={d.name}>
                    <strong>{d.name}</strong>
                    <p>{d.description}</p>
                  </li>
                ))}
              </ul>
            </article>
          ))}
        </div>
      </section>

      <section className="gift-self-block">
        <div className="landing-wrap">
          <p className="landing-eyebrow">Your own table</p>
          <h2>Like what you see?</h2>
          <p>Our Weekly Kitchen cooks a menu like these every week, for your household or as a gift. How it works, pricing and how to join are all on our home page.</p>
          <div className="gift-self-actions">
            <a className="landing-btn" href="/">Learn more</a>
            <a className="landing-btn landing-btn--outline" href="/gift">Gift a package</a>
          </div>
        </div>
      </section>

      <footer className="landing-footer">
        <div className="landing-wrap">
          <p className="landing-contact" style={{ paddingTop: '40px' }}>Questions? Write to us at <a href="mailto:info@dinnerwithcharles.com">info@dinnerwithcharles.com</a>.</p>
        </div>
        <div className="landing-wrap landing-footer-bottom">
          <a href="/" className="landing-logo" aria-label="Dinner with Charles home"><img src="/Gold Horizontal Logo.png" alt="Dinner with Charles" /></a>
        </div>
        <div className="landing-wrap landing-footer-copy">
          <small>© {new Date().getFullYear()} Dinner with Charles</small>
        </div>
      </footer>
    </div>
  )
}
