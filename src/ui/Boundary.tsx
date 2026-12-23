// When a screen breaks, only that screen is replaced, with a way out. Without this an error
// in one page leaves the whole window empty.
import { Component, type ReactNode } from "react";

export class Boundary extends Component<{ children: ReactNode; onHome?: () => void }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <div className="page on">
        <div className="card c-bad" role="alert">
          <h2 style={{ marginTop: 0 }}>This screen could not be shown</h2>
          <p className="small">Your data is safe. Try again, or go to another screen.</p>
          <p className="small" style={{ overflowWrap: "anywhere" }}><code>{error.message.slice(0, 300)}</code></p>
          <div className="row" style={{ gap: 8, marginTop: 12 }}>
            <button className="btn primary" onClick={() => this.setState({ error: null })}>Try again</button>
            {this.props.onHome ? <button className="btn" onClick={this.props.onHome}>Go to Home</button> : <button className="btn" onClick={() => location.reload()}>Reload Job Desk</button>}
          </div>
        </div>
      </div>
    );
  }
}
