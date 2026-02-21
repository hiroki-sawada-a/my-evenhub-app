import { useRef, useEffect } from 'react';

export default function SystemLog({ logs }) {
  const ref = useRef(null);

  useEffect(() => {
    if (ref.current) ref.current.scrollTop = ref.current.scrollHeight;
  });

  return (
    <div id="syslog" ref={ref}>
      {logs.map((entry, i) => <div key={i}>{entry}</div>)}
    </div>
  );
}
