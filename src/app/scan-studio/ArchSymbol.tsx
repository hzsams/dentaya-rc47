/** Occlusal symbols share the arch orientation used by the case editor. */
export default function ArchSymbol({arch}:{arch:'upper'|'lower'|'bite'}) {
  return <svg viewBox="0 0 40 36" width="36" height="32" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.45" strokeLinejoin="round" strokeLinecap="round">
    {arch==='bite' ? <>
      <path d="M3 8 Q20 2 37 8 L36 15 31 18 26 15 21 18 15 15 10 18 4 15Z" fill="currentColor" fillOpacity=".15"/>
      <path d="M4 19 L10 22 15 19 21 22 26 19 31 22 36 19 36 27 Q20 33 4 27Z"/>
      <path d="M10 8V16M20 6V16M30 8V16M10 24V28M20 24V29M30 24V28"/>
    </> : <g transform={arch==='lower'?'translate(0 36) scale(1 -1)':undefined}>
      {[1,-1].map(sign=><g key={sign} transform={'translate(20 0) scale('+sign+' 1)'}>
        <path d="M.9 3Q5 2 7 4L5 9 1 8Z M8 4.5 13 8 9 12 6 10Z M14 9 16 14 11 16 10 13Z M16.5 15.5 17.5 20 12 21 11.5 17Z M17.5 21.5 18 26.5 12 27 12 22.5Z M18 28 18 33 12 33 12 28.5Z" fill="currentColor" fillOpacity=".14"/>
      </g>)}
      {arch==='upper'&&<path d="M11 27 Q10 12 20 12 Q30 12 29 27" strokeOpacity=".6"/>}
    </g>}
  </svg>;
}
