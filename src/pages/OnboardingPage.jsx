import relayLogo from '../assets/dugout-relay.png'
import './setup.css'
import { ArrowRight, Info } from 'lucide-react'
import { useState } from 'react'
import { setTeamConfig, setPin, setDivision as saveDivision } from '../storage'

const webBeta = import.meta.env.VITE_WEB_BETA === 'true'

export default function OnboardingPage({ onComplete }) {
  const [teamName, setTeamName] = useState('')
  const [division, setDivision] = useState('')
  const [pin, setPinValue] = useState('')
  const [errors, setErrors] = useState({})

  function validate() {
    const e = {}
    if (!teamName.trim()) e.teamName = 'Team name is required'
    if (!division.trim()) e.division = 'Division is required'
    if (!pin || pin.length < 4 || !/^\d+$/.test(pin)) e.pin = 'PIN must be 4 or more digits'
    return e
  }

  function handleSubmit(ev) {
    ev.preventDefault()
    const errs = validate()
    if (Object.keys(errs).length > 0) { setErrors(errs); return }
    setTeamConfig({ name: teamName.trim(), division: division.trim(), setupComplete: true })
    saveDivision(division.trim())
    setPin(pin)
    onComplete()
  }

  return (
    <div className="team-entry">
      <div className="entry-panel">
        <div className="entry-heading">
          <img src={relayLogo} width="56" height="56" className="rounded-xl" alt="" />
          <div>
            <span>{webBeta ? 'Web beta · Team setup' : 'Team setup · 1 of 2'}</span>
            <h1>Dugout Relay</h1>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="entry-body space-y-4">
          <h2 className="text-lg font-bold">{webBeta ? 'Slowpitch scoring and stats' : "Let's get your team set up"}</h2>
          {webBeta && <>
          <p className="text-sm text-gray-600">This beta saves games on this device. To install it, use Add to Home Screen in Safari or Chrome. Export a backup from Team settings before switching devices or clearing browser data.</p>
          <a className="btn btn-ghost w-full" href="?practice">Try a practice inning</a>
          <a className="btn btn-ghost w-full" href="?sample-stats">Explore sample stats</a>
          </>}
          <div>
            <label htmlFor="teamName" className="block text-sm text-gray-600 mb-1">Team name</label>
            <input
              id="teamName" aria-invalid={!!errors.teamName} aria-describedby={errors.teamName ? 'teamName-error' : undefined}
              value={teamName}
              onChange={e => setTeamName(e.target.value)}
              placeholder="e.g. Wildcats"
              className="input"
            />
            {errors.teamName && <p role="alert" id="teamName-error" className="text-red-500 text-xs mt-1">{errors.teamName}</p>}
          </div>

          <div>
            <label htmlFor="division" className="block text-sm text-gray-600 mb-1">Division / league</label>
            <input
              id="division" aria-invalid={!!errors.division} aria-describedby={errors.division ? 'division-error' : undefined}
              value={division}
              onChange={e => setDivision(e.target.value)}
              placeholder="e.g. Division 2"
              className="input"
            />
            {errors.division && <p role="alert" id="division-error" className="text-red-500 text-xs mt-1">{errors.division}</p>}
          </div>

          <div className="setup-note">
            <Info size={16} className="inline" aria-hidden /> For <strong>mixed co-ed slow-pitch softball</strong>. Alternate BBH and SBH throughout the lineup.
          </div>

          <div>
            <label htmlFor="pin" className="block text-sm text-gray-600 mb-1">Admin PIN (4+ digits)</label>
            <input
              id="pin" aria-invalid={!!errors.pin} aria-describedby={errors.pin ? 'pin-error' : undefined}
              type="password"
              inputMode="numeric"
              value={pin}
              onChange={e => setPinValue(e.target.value)}
              placeholder="••••"
              className="input"
            />
            {errors.pin && <p role="alert" id="pin-error" className="text-red-500 text-xs mt-1">{errors.pin}</p>}
          </div>

          <button
            type="submit"
            className="btn btn-primary w-full"
          >
            Set up my team <ArrowRight size={18} aria-hidden />
          </button>

          <p className="text-center text-xs text-gray-600">You can update all of this later in Admin settings</p>
        </form>
      </div>
    </div>
  )
}
