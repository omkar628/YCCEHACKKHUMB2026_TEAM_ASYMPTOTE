import { ArrowUpRight } from 'lucide-react'
import { FOOTER_CREDITS } from '../data/consoleCopy.js'

export default function Footer() {
  return (
    <footer className="signal-footer">
      <div className="footer-topline mono"><span>ORBITAL / EARTH OBSERVATION</span><a href="#top">RETURN TO TOP <ArrowUpRight size={14} /></a></div>
      <div className="footer-display"><span>Orbital</span><span>Health</span></div>
      <div className="footer-rule" />
      <div className="footer-bottom mono"><span>{FOOTER_CREDITS}</span><span>RADIOMETRIC PRECISION / FIELD-READY SIGNAL</span></div>
    </footer>
  )
}
