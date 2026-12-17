// Native buttons keep touch, keyboard and screen-reader controls equivalent.
export default function BaseDiamond({ bases, onToggle }) {
  return (
    <div className="live-diamond" role="group" aria-label="Runners on base">
      <svg viewBox="0 0 132 104" aria-hidden="true">
        <path d="M66 17 110 60 66 99 22 60Z" fill="#def1eb" stroke="#006754" strokeWidth="2" />
        <circle cx="66" cy="60" r="6" fill="#8ecdb7" />
        <path d="M59 89H73V96L66 102 59 96Z" fill="#10243e" />
      </svg>
      {['First', 'Second', 'Third'].map((base, i) => (
        <button key={base} type="button" aria-label={base + ' base'}
          aria-pressed={!!bases[i]} onClick={() => onToggle(i)}>
          <span><b>{i + 1}</b></span>
        </button>
      ))}
    </div>
  )
}
