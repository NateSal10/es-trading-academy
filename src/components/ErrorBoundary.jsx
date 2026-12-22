import { Component } from 'react'

/** Keeps one broken screen from blanking the whole app. Resets when `resetKey` changes. */
export default class ErrorBoundary extends Component {
  state = { error: null, key: this.props.resetKey }

  static getDerivedStateFromError(error) { return { error } }
  static getDerivedStateFromProps(props, state) {
    return props.resetKey === state.key ? null : { error: null, key: props.resetKey }
  }
  componentDidCatch(error, info) { console.error(error, info.componentStack) }

  render() {
    if (!this.state.error) return this.props.children
    return (
      <div className="center">
        <div>
          <h1>This page stopped working</h1>
          <p className="quiet">Your trades and settings are safe. Reloading usually fixes it.</p>
          <button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>Reload</button>
        </div>
      </div>
    )
  }
}
