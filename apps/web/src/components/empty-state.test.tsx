import { render, screen } from '@testing-library/react';
import { Inbox } from 'lucide-react';
import { describe, expect, it } from 'vitest';
import { EmptyState } from './empty-state';

describe('EmptyState', () => {
  it('renders the title, the description and the action', () => {
    render(
      <EmptyState
        icon={Inbox}
        title="No tenés tickets asignados"
        description="Van a aparecer acá apenas lleguen."
        action={<button>Ver todos</button>}
      />,
    );
    expect(screen.getByRole('heading', { name: 'No tenés tickets asignados' })).toBeInTheDocument();
    expect(screen.getByText('Van a aparecer acá apenas lleguen.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ver todos' })).toBeInTheDocument();
  });

  it('omits the optional parts', () => {
    const { container } = render(<EmptyState icon={Inbox} title="Sin resultados" />);
    expect(container.querySelectorAll('p')).toHaveLength(0);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});
