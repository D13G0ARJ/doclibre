import { Component, type ReactNode } from 'react';
import { AlertTriangle } from 'lucide-react';

/**
 * Si un editor falla al dibujarse, en lugar de dejar la pantalla en blanco
 * se muestra un aviso con la opción de volver al inicio. Los cambios que
 * hubiera quedan en el autoguardado y se pueden recuperar desde allí.
 */
export class Protector extends Component<{ children: ReactNode; volver: () => void }, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error) {
    console.error('Error en el editor', error);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="cargando-editor fallo">
        <AlertTriangle size={36} />
        <strong>Algo falló al mostrar este archivo</strong>
        <span>{this.state.error.message}</span>
        <button
          className="btn btn-principal"
          onClick={() => {
            this.setState({ error: null });
            this.props.volver();
          }}
        >
          Volver al inicio
        </button>
      </div>
    );
  }
}
