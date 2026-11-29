import React from 'react'
import { CARD_PRICE, BASE_ENTREES, BASE_SALADS, EXTRA_ENTREE_PRICE, EXTRA_SALAD_PRICE, MESSENGER_FEE_RANGE } from '../lib/pricing'
import { GIFT_COPY, GIFT_PACKAGES, GIFT_PROMO_ENDS_LABEL, giftPromoActive, giftPackagePrice, GIFT_DELIVERY_PER_WEEK } from '../lib/gift'
import '../styles/landing.css'

const INSTAGRAM_URL = 'https://www.instagram.com/dinnerwithcharles/'

const STEPS = [
  {
    title: 'A new menu each week',
    body: 'Every week we write a fresh menu of entrées, sides and extras, built around what’s in season.'
  },
  {
    title: 'Choose what you love',
    body: `Pick ${BASE_ENTREES} entrées and ${BASE_SALADS} sides for your household. Want more? Add extra dishes or an add-on to round out the week.`
  },
  {
    title: 'We cook from scratch',
    body: 'Every dish is cooked from scratch, fresh for delivery day, with the care we’d give our own family’s dinner.'
  },
  {
    title: 'Delivered to your door',
    body: 'Choose the delivery windows that work for you. Every container comes labeled, with simple reheat instructions.'
  }
]

export default function LandingPage({ onSignIn, onJoin }) {
  return (
    <div className="landing">
      <header className="landing-header">
        <div className="landing-wrap">
          <a href="/" className="landing-logo" aria-label="Dinner with Charles home"><img src="/Gold Horizontal Logo.png" alt="Dinner with Charles" /></a>
          <div className="landing-header-actions">
            <a className="landing-link landing-link--menus" href="/menus">Sample menus</a>
            <a className="landing-link" href="/gift">Gift a package</a>
            <button className="landing-link" onClick={onSignIn}>Sign In</button>
            <button className="landing-btn" onClick={onJoin}>Request to Join</button>
          </div>
        </div>
      </header>

      <a className="landing-ribbon" href="/gift">
        <span className="landing-wrap"><strong>Give a week of dinners.</strong> Gift packages from ${CARD_PRICE + GIFT_DELIVERY_PER_WEEK}, delivered anywhere in Manhattan. <em>Gift a package →</em></span>
      </a>

      <section className="landing-hero">
        <div className="landing-wrap">
          <div>
            <p className="landing-eyebrow">Weekly Kitchen</p>
            <h1>Your own private chef, cooking for your family the way we cook for ours.</h1>
            <p>
              Each week we cook a fresh menu of entrées and sides from scratch and deliver it to your door,
              ready to reheat and enjoy. Weeknight dinners, taken care of.
            </p>
            <div className="landing-hero-actions">
              <button className="landing-btn" onClick={onJoin}>Request to Join</button>
              <a className="landing-btn landing-btn--outline" href="/gift">Gift a package</a>
              <button className="landing-link landing-hero-signin" onClick={onSignIn}>Sign In</button>
            </div>
            <p className="landing-hero-menus">Curious what a week looks like? <a href="/menus">See sample menus</a>.</p>
          </div>
          <img className="landing-hero-photo" src="/images/roast-chicken-wide.jpg" alt="Sliced roast chicken with mustard sauce, baby potatoes and carrots on a burgundy plate" />
        </div>
      </section>

      <section className="landing-section landing-section--white">
        <div className="landing-wrap">
          <div className="landing-section-head">
            <p className="landing-eyebrow">How it works</p>
            <h2>Home cooking, without the cooking.</h2>
          </div>
          <div className="landing-steps">
            {STEPS.map((step, idx) => (
              <div key={step.title} className="landing-step">
                <p className="landing-step-num">0{idx + 1}</p>
                <h3>{step.title}</h3>
                <p>{step.body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="landing-gift">
        <div className="landing-wrap">
          <div>
            <p className="landing-eyebrow">Gift a package</p>
            <h2>{GIFT_COPY.headline}</h2>
            {GIFT_COPY.body.map((line, i) => <p key={i}>{line}</p>)}
            <a className="landing-btn" href="/gift">Gift a package</a>
          </div>
          <div className="landing-gift-card">
            <p className="landing-eyebrow">{giftPromoActive() ? 'Holiday promotion' : 'Gift packages'}</p>
            <ul>
              {GIFT_PACKAGES.map(p => <li key={p.weeks}><span>{p.weeks} week{p.weeks === 1 ? '' : 's'}</span><span>{giftPromoActive() && p.savings > 0 ? `save $${p.savings}` : `$${giftPackagePrice(p.weeks) + p.weeks * GIFT_DELIVERY_PER_WEEK}`}</span></li>)}
            </ul>
            <p className="landing-gift-ends">{giftPromoActive() ? `Offer ends ${GIFT_PROMO_ENDS_LABEL}` : '3 entrées and 2 sides each week, delivery anywhere in Manhattan included, plus tax.'}</p>
          </div>
        </div>
      </section>

      <section className="landing-band" role="img" aria-label="Tomato spaghetti being plated with tongs">
        <div className="landing-wrap">
          <p className="landing-eyebrow">The menu</p>
          <h2>Inspired by where we’ve traveled and what we love to eat.</h2>
          <p>
            Menus change every week, from <a href="/menus#japan">Japanese beef curry</a> to <a href="/menus#autumn-classics">chicken Parmesan</a> and <a href="/menus#peppercorn-and-portugal">Portuguese salt cod fritters</a>, so there’s always
            something new to look forward to.
          </p>
          <a className="landing-btn landing-btn--light" href="/menus">See sample menus</a>
        </div>
      </section>

      <section className="landing-section">
        <div className="landing-wrap">
          <p className="landing-eyebrow">From our kitchen</p>
          <div className="landing-gallery">
            <img src="/images/soup-greens.jpg" alt="Creamy potato and greens soup topped with seared sausage and microgreens" />
            <img className="landing-gallery-right" src="/images/beets-pistachio.jpg" alt="Roasted beets over whipped cheese with pistachios and microgreens" />
            <img className="landing-gallery-low" src="/images/salmon-mushroom-bowl.jpg" alt="Seared salmon and roasted mushrooms over rice in a blue bowl, beside a white teapot" />
            <img className="landing-gallery-high" src="/images/salmon-lime-plate.jpg" alt="Seared salmon with green beans, roasted potatoes, salsa verde and a lime half on a black plate" />
          </div>
        </div>
      </section>

      <section className="landing-section landing-section--white">
        <div className="landing-wrap landing-about landing-about--flip">
          <img src="/images/sesame-packet.jpg" alt="Packets of toasted sesame seeds labeled Add to cabbage salad" />
          <div>
            <p className="landing-eyebrow">The details</p>
            <h2>Thoughtful down to the last sprinkle.</h2>
            <p>
              Crunchy toppings, dressings and garnishes come packed on the side and labeled for the dish they
              belong to, so everything tastes as fresh at your table as it did in our kitchen.
            </p>
            <p>
              Every container is labeled, and every delivery comes with a reheat guide written for that
              week’s menu.
            </p>
          </div>
        </div>
      </section>

      <section className="landing-section">
        <div className="landing-wrap landing-plan">
          <img className="landing-plan-img--bowl" src="/images/salmon-mushroom-teapot.jpg" alt="Seared salmon and roasted mushrooms over rice in a blue bowl, beside a white teapot" />
          <div>
            <p className="landing-eyebrow">Your week</p>
            <div className="landing-price-card">
              <p className="landing-price">${CARD_PRICE}<span className="landing-price-tax"> plus tax</span></p>
              <p className="landing-price-sub">{BASE_ENTREES} entrées + {BASE_SALADS} sides, cooked and delivered</p>
              <p className="landing-price-serves">Each dish serves two to three, depending on the dish and the appetites at your table.</p>
              <ul className="landing-price-list">
                <li><span>Extra entrée</span><span>${EXTRA_ENTREE_PRICE} each</span></li>
                <li><span>Extra side</span><span>${EXTRA_SALAD_PRICE} each</span></li>
                <li><span>Optional add-ons</span><span>Priced weekly</span></li>
                <li><span>Outside our walking range</span><span>Pickup in NoMad, or messenger at cost ({MESSENGER_FEE_RANGE})</span></li>
              </ul>
              <p className="landing-price-note">
                Delivery is included in NoMad, Gramercy, Kips Bay, Murray Hill, Hudson Yards and some parts of Chelsea. Everywhere else in Manhattan, please choose pickup in NoMad or Uber messenger delivery at cost ($12–18, depending on delivery conditions).
              </p>
            </div>
          </div>
        </div>
      </section>

      <section className="landing-section landing-section--white">
        <div className="landing-wrap landing-about">
          <img className="landing-about-img--family" src="/images/charles-fish-rice.jpg" alt="A toddler reaching for a plate of fish and rice topped with scallions" />
          <div>
            <p className="landing-eyebrow">Who we are</p>
            <h2>A kitchen that cooks like family.</h2>
            <p>
              Dinner with Charles started the way most good meals do, cooking for the people around our own table.
              Charles is our son, and we cook for him the way any parent would want to: real ingredients, made from
              scratch, nothing we wouldn’t eat ourselves. Our Weekly Kitchen brings that same food to yours.
            </p>
            <p>
              The menu follows the seasons and the places we’ve traveled, and it’s always made the way we’d make
              it for ourselves at home.
            </p>
          </div>
        </div>
      </section>

      <section className="landing-section">
        <div className="landing-wrap landing-about landing-about--flip">
          <img className="landing-about-img--pastry" src="/images/pastry-bites.jpg" alt="Golden pastry bites with chopsticks and a cup of soup" />
          <div>
            <p className="landing-eyebrow">Private chef</p>
            <h2>An evening at your table, cooked in your kitchen.</h2>
            <p>
              Beyond the weekly delivery, Chef Robert cooks in private homes. A dinner for two, a table of
              twelve, a weekend with friends. The menu is written for you, built around the season and the
              people coming, and cooked course by course while you sit down.
            </p>
            <p>
              Robert spent years as a restaurant owner and corporate executive chef across many cuisines.
              The same care that goes into every container goes into every plate.
            </p>
            <div className="landing-hero-actions">
              <a className="landing-btn landing-btn--outline" href="mailto:info@dinnerwithcharles.com?subject=Private%20dinner%20inquiry">Inquire about a dinner</a>
              <a className="landing-link" href="https://instagram.com/dinnerwithcharles" target="_blank" rel="noreferrer">or message us on Instagram</a>
            </div>
          </div>
        </div>
      </section>

      <section className="landing-join">
        <div className="landing-wrap">
          <p className="landing-eyebrow">Join us</p>
          <h2>Pull up a chair.</h2>
          <p>
            Tell us a little about your household and we’ll be in touch to get your first week of dinners
            on the table. We review every application personally.
          </p>
          <button className="landing-btn" onClick={onJoin}>Request to Join</button>
        </div>
      </section>

      <footer className="landing-footer">
        <div className="landing-wrap landing-follow">
          <div>
            <p className="landing-eyebrow">Follow along</p>
            <h3>See what’s cooking on Instagram.</h3>
            <p>New menus, behind-the-scenes moments and the latest from our kitchen.</p>
          </div>
          <a className="landing-ig" href={INSTAGRAM_URL} target="_blank" rel="noopener noreferrer" aria-label="Follow @dinnerwithcharles on Instagram">
            <span className="landing-ig-tile" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><rect x="3" y="3" width="18" height="18" rx="5" /><circle cx="12" cy="12" r="4" /><circle cx="17.5" cy="6.5" r="1" fill="currentColor" stroke="none" /></svg>
            </span>
            <span>
              <strong>@dinnerwithcharles</strong>
              <small>Follow us on Instagram</small>
            </span>
          </a>
        </div>
        <div className="landing-wrap">
          <p className="landing-contact">Questions? Write to us at <a href="mailto:info@dinnerwithcharles.com">info@dinnerwithcharles.com</a>.</p>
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
