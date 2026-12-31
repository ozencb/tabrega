const PATHS = {
  play: 'M7 4l13 8-13 8z',
  pause: 'M7 5h3v14H7zM14 5h3v14h-3z',
  loop: 'M4 11V9a3 3 0 013-3h12M16 3l3 3-3 3M20 13v2a3 3 0 01-3 3H5M8 21l-3-3 3-3',
  trainer: 'M3 20h5v-5h5v-5h5V4h3',
  click: 'M8 3h8l4 18H4zM12 16l6-10M6 16h12',
  tracks: 'M5 4v16M12 4v16M19 4v16M3 9h4M10 15h4M17 8h4',
  tuner: 'M8 3v7a4 4 0 008 0V3M12 14v7',
  neck: 'M3 6h18v12H3zM9 6v12M15 6v12M3 12h18',
  speed: 'M4 18a9 9 0 1116 0M12 14l5-5',
  heart: 'M12 20S4 15 4 9a4 4 0 018-1 4 4 0 018 1c0 6-8 11-8 11z',
  save: 'M12 4v11M7 11l5 5 5-5M4 20h16',
  back: 'M15 5l-7 7 7 7',
  next: 'M9 5l7 7-7 7',
  search: 'M17 11a6 6 0 11-12 0 6 6 0 0112 0zM16 16l4 4',
  plus: 'M12 5v14M5 12h14',
  menu: 'M4 7h16M4 12h16M4 17h16',
  warning: 'M12 4l9 16H3zM12 10v4M12 17v.1',
  edit: 'M4 20l1-5L16 4l4 4L9 19z',
  more: 'M5 12v.1M12 12v.1M19 12v.1',
  settings: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4',
  undo: 'M8 5L4 9l4 4M4 9h10a5 5 0 010 10h-3',
  redo: 'M16 5l4 4-4 4M20 9H10a5 5 0 000 10h3',
  expand: 'M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7',
  drag: 'M9 6v.1M15 6v.1M9 12v.1M15 12v.1M9 18v.1M15 18v.1',
}

export type IconName = keyof typeof PATHS

export function Icon({ name }: { name: IconName }) {
  return (
    <svg className="icon" viewBox="0 0 24 24" aria-hidden="true" {...(name === 'more' || name === 'drag' ? { style: { strokeWidth: 3.2 } } : {})}>
      <path d={PATHS[name]} />
    </svg>
  )
}
