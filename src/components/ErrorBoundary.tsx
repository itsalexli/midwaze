import { Component, type ReactNode } from 'react'

/** Shows a way back instead of a blank white page if something breaks. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null }

  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  componentDidCatch(error: Error) {
    console.error('Midway crashed:', error)
  }

  render() {
    if (!this.state.error) return this.props.children
    return (
      <div className="center-screen">
        <div className="card narrow">
          <p className="eyebrow">Error</p>
          <h1>Something went wrong.</h1>
          <p className="muted">Your meetup is saved. Reload the page to pick up where you left off.</p>
          <button className="btn-primary" onClick={() => window.location.reload()}>
            Reload
          </button>
        </div>
      </div>
    )
  }
}
