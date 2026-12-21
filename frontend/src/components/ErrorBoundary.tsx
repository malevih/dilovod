/* A page that crashes while drawing shows a message with a code instead of a white screen,
   and the error goes to the server (the admin sees it in «Помилки програми»). */
import { Component, type ErrorInfo, type ReactNode } from "react";
import { reportError } from "../reportErrors";

type State = { code: string | null };

export class ErrorBoundary extends Component<{ children: ReactNode; resetKey: string }, State> {
  state: State = { code: null };

  static getDerivedStateFromError(): State {
    return { code: Math.random().toString(16).slice(2, 10) };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    reportError(`${error.message} [код ${this.state.code ?? "?"}]`, `${error.stack ?? ""}\n${info.componentStack ?? ""}`);
  }

  componentDidUpdate(previous: { resetKey: string }) {
    if (previous.resetKey !== this.props.resetKey && this.state.code) this.setState({ code: null });
  }

  render() {
    if (!this.state.code) return this.props.children;
    return (
      <div className="content">
        <div className="alert err" role="alert">
          <b>!</b>
          <span>
            Щось пішло не так на цій сторінці. Повідомте адміністратору код: <code>{this.state.code}</code>.{" "}
            <button className="linkish" onClick={() => location.reload()}>Оновити сторінку</button>
          </span>
        </div>
      </div>
    );
  }
}
