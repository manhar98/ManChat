import React, { Suspense } from 'react';
class LoadBoundary extends React.Component {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    return this.state.failed ? <div role="alert" style={{padding:16}}>Screen could not load. <button type="button" onClick={() => window.location.reload()}>Reload ManChat</button></div> : this.props.children;
  }
}
export default function LazyScreen({children}) {
  return <LoadBoundary><Suspense fallback={<div role="status" aria-live="polite" style={{padding:16}}>Loading ManChat…</div>}>{children}</Suspense></LoadBoundary>;
}
