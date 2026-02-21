export default function StatusBar({ cls, text }) {
  return (
    <div id="status-bar">
      <div id="status-dot" className={cls}></div>
      <span id="status-text">{text}</span>
    </div>
  );
}
