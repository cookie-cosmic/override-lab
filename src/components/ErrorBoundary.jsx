import React from 'react'
import { Btn, Card, Note } from './ui.jsx'

/**
 * One failing screen must not take the whole app down. Without a boundary a thrown render
 * leaves the shell empty — on a dark theme that reads as a black screen with no way back.
 * The message stays on screen so the failure can be described, and the rest of the app keeps
 * working because only the routed view is inside the boundary.
 */
export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props)
    this.state = { error: null }
  }

  static getDerivedStateFromError(error) {
    return { error }
  }

  componentDidCatch(error, info) {
    // The console keeps the stack; the screen keeps a sentence a team member can act on.
    console.error('a screen failed to render', error, info)
  }

  render() {
    if (!this.state.error) return this.props.children
    return (
      <Card title="This screen hit an error">
        <Note tone="bad">{this.state.error?.message || String(this.state.error)}</Note>
        <p className="small dim">
          The screen itself failed, not your session. Reload the screen, or go back to Home and open it again.
        </p>
        <div className="row" style={{ gap: 6 }}>
          <Btn size="sm" variant="primary" onClick={() => this.setState({ error: null })}>Reload this screen</Btn>
          <Btn size="sm" variant="ghost" onClick={() => { this.setState({ error: null }); window.location.hash = '#/home' }}>Go to Home</Btn>
        </div>
      </Card>
    )
  }
}
