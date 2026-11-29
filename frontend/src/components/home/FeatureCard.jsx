import { Link } from 'react-router-dom'

function FeatureCard({ number, title, description, icon, href, to }) {
  const CardLink = to ? Link : 'a'
  return (
    <CardLink className="feature-card" {...(to ? { to } : { href })}>
      <div className="feature-card__top">
        <div className="feature-icon"><img src={icon} alt="" /></div>
        <span>{number}</span>
      </div>
      <h3>{title}</h3>
      <p>{description}</p>
      <div className="feature-link">Selengkapnya <span aria-hidden="true">&rarr;</span></div>
    </CardLink>
  )
}

export default FeatureCard
