const sparkPositions = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight'];

export function ElectricitySparks() {
  return <div className="energy-sparks" aria-hidden="true">{sparkPositions.map((position) => <svg key={position} className={`energy-spark energy-spark--${position}`} viewBox="0 0 24 24">
    <path d="M14.1 2.5 5.8 13h5.1l-.9 8.5L18.5 11h-5.4l1-8.5Z" />
  </svg>)}</div>;
}
