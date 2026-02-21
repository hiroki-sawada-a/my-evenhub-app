import { useRef, useEffect } from 'react';

export default function TranscriptPanel({ label, history, partial, streaming, placeholderText, variant }) {
  const boxRef = useRef(null);

  useEffect(() => {
    if (boxRef.current) boxRef.current.scrollTop = boxRef.current.scrollHeight;
  });

  const entries = history.map((e, i) => (
    <div key={i} className="history-entry">{e}</div>
  ));

  let extra = null;
  if (partial) extra = <div className="history-entry" style={{ opacity: 0.6, fontStyle: 'italic' }}>{partial}</div>;
  if (streaming) extra = <div className="history-entry">{streaming}</div>;

  const isEmpty = entries.length === 0 && !extra;

  return (
    <div className="panel" id={`${variant}-panel`}>
      <div className="panel-label">{label}</div>
      <div className="panel-content" id={`${variant}-box`} ref={boxRef}>
        {isEmpty ? <span className="placeholder">{placeholderText}</span> : <>{entries}{extra}</>}
      </div>
    </div>
  );
}
