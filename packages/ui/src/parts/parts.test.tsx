import { render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { describe, expect, test, vi } from 'vitest';
import { Button } from './Button.tsx';
import { Chip } from './Chip.tsx';
import { Cover } from './Cover.tsx';
import { Portrait } from './Portrait.tsx';
import { Sheet } from './Sheet.tsx';

describe('parts', () => {
  test('Cover without src shows the first letter of the title', () => {
    render(<Cover title="비 오는 날의 책방" ratio="3/4" />);
    expect(screen.getByText('비')).toBeInTheDocument();
    expect(screen.queryByRole('img')).toBeNull();
  });

  test('Cover with src shows the image with the title as alt', () => {
    render(<Cover src="oc-asset://pack/seoha/cover.png" title="책방" ratio="3/4" />);
    expect(screen.getByRole('img', { name: '책방' })).toHaveAttribute('src', 'oc-asset://pack/seoha/cover.png');
  });

  test('a disabled primary Button does not fire clicks', async () => {
    const onClick = vi.fn();
    render(<Button variant="primary" disabled onClick={onClick}>대화 시작</Button>);
    await userEvent.click(screen.getByRole('button', { name: '대화 시작' }));
    expect(onClick).not.toHaveBeenCalled();
  });

  test('Button fires clicks when enabled', async () => {
    const onClick = vi.fn();
    render(<Button variant="secondary" onClick={onClick}>다시</Button>);
    await userEvent.click(screen.getByRole('button', { name: '다시' }));
    expect(onClick).toHaveBeenCalledOnce();
  });

  test('a clickable Chip reports its selected state', () => {
    render(<Chip selected onClick={() => undefined}>서하</Chip>);
    expect(screen.getByRole('button', { name: '서하' })).toHaveAttribute('aria-pressed', 'true');
  });

  test('Portrait without src shows the initial', () => {
    render(<Portrait name="서하" size={40} />);
    expect(screen.getByText('서')).toBeInTheDocument();
  });

  test('Sheet shows its content when open and closes with Escape', async () => {
    const onClose = vi.fn();
    const { rerender } = render(<Sheet open={false} title="기억" onClose={onClose}><p>내용</p></Sheet>);
    expect(screen.queryByText('내용')).toBeNull();
    rerender(<Sheet open title="기억" onClose={onClose}><p>내용</p></Sheet>);
    expect(screen.getByRole('dialog', { name: '기억' })).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalled();
  });
});
