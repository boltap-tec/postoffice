import Icon from './Icon'
import { copyText } from '../utils'
import { missentLink } from '../missent'

// The no-login link offices use to enter missent articles.
export default function MissentLinkCard({ division, onToast }) {
  const link = missentLink(division.slug)
  const share = `${division.name}: daily Missent & Redirection entry link:\n${link}`
  return (
    <div className="card">
      <h3><Icon name="link" size={18} />Missent &amp; Redirection link — {division.name}</h3>
      <p className="muted small">Share this with all offices. They pick their office and enter the day&apos;s articles, or mark Nil. No login needed. If the division has an entry PIN for Aadhaar, the same PIN is asked here.</p>
      <div className="linkbox"><a href={link} target="_blank" rel="noreferrer">{link}</a></div>
      <div className="row wrap gap">
        <button className="btn" onClick={async () => { if (await copyText(link)) onToast({ text: 'Link copied' }) }}>Copy link</button>
        <a className="btn c-wa" href={`https://wa.me/?text=${encodeURIComponent(share)}`} target="_blank" rel="noreferrer">Share on WhatsApp</a>
      </div>
    </div>
  )
}
