import { Component, type ReactNode } from 'react'
import { Rook } from './Rook.tsx'

/** Says so when the app breaks, instead of leaving an empty page. */
export class Crash extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null }

  static getDerivedStateFromError = (error: unknown) => ({ error: error instanceof Error ? error : new Error(String(error)) })

  // Going to another page starts afresh.
  private reset = () => { if (this.state.error) this.setState({ error: null }) }
  componentDidMount() { window.addEventListener('hashchange', this.reset) }
  componentWillUnmount() { window.removeEventListener('hashchange', this.reset) }

  render() {
    const { error } = this.state
    if (!error) return this.props.children
    return (
      <main>
        <div className="message">
          <Rook mood="sad" />
          <h1>Something broke</h1>
          <p role="alert">Your progress is safe on this device. Reload to go on.</p>
          <div className="acts"><button className="primary" onClick={() => location.reload()}>Reload</button><a href="#/" className="button">Go to the start page</a></div>
          <p className="basis">If it keeps happening, this helps to fix it: {error.message.slice(0, 200)}</p>
        </div>
      </main>
    )
  }
}
