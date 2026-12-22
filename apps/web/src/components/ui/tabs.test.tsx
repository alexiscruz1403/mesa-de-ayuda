import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { TabPanel, Tabs } from './tabs';

const items = [
  { value: 'a', label: 'Clientes' },
  { value: 'b', label: 'Empresas' },
] as const;

function Example() {
  const [tab, setTab] = useState<'a' | 'b'>('a');
  return (
    <>
      <Tabs id="x" label="Vistas" value={tab} items={items} onChange={setTab} />
      <TabPanel id="x" value={tab}>
        Panel {tab}
      </TabPanel>
    </>
  );
}

describe('Tabs', () => {
  it('changes the panel and keeps both linked', async () => {
    render(<Example />);
    await userEvent.click(screen.getByRole('tab', { name: 'Empresas' }));
    expect(screen.getByRole('tab', { name: 'Empresas' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tabpanel', { name: 'Empresas' })).toHaveTextContent('Panel b');
  });

  it('moves with the arrows, wrapping around, with one tab stop', async () => {
    render(<Example />);
    await userEvent.tab();
    expect(screen.getByRole('tab', { name: 'Clientes' })).toHaveFocus();
    await userEvent.keyboard('{ArrowLeft}');
    expect(screen.getByRole('tab', { name: 'Empresas' })).toHaveFocus();
    expect(screen.getByRole('tabpanel')).toHaveTextContent('Panel b');
    expect(screen.getByRole('tab', { name: 'Clientes' })).toHaveAttribute('tabindex', '-1');
  });
});
