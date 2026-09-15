import { createElement } from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, expect, it, vi } from 'vitest';
import { SupportForm } from './support-form';

let renderer: ReactTestRenderer | undefined;

afterEach(() => {
  if (renderer) act(() => renderer!.unmount());
  renderer = undefined;
  vi.unstubAllGlobals();
});

async function submit(request: <T>(path: string, options?: RequestInit) => Promise<T>) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const fields = new Map<string, string>([
    ['name', 'Alex Customer'],
    ['email', 'alex@example.test'],
    ['subject', 'Scan question'],
    ['message', 'I need help understanding the latest scan results.'],
  ]);
  vi.stubGlobal(
    'FormData',
    class {
      get(name: string) {
        return fields.get(name) ?? null;
      }
    },
  );
  const reset = vi.fn();
  await act(async () => {
    renderer = create(createElement(SupportForm, { request }));
    await Promise.resolve();
  });
  const onSubmit = renderer!.root.findByType('form').props.onSubmit as (event: {
    preventDefault(): void;
    currentTarget: { reset(): void };
  }) => Promise<void>;
  await act(async () => {
    await onSubmit({ preventDefault() {}, currentTarget: { reset } });
  });
  return reset;
}

it('only confirms support after the backend accepts the request', async () => {
  const calls: Array<{ path: string; options: RequestInit | undefined }> = [];
  const request = <T>(path: string, options?: RequestInit): Promise<T> => {
    calls.push({ path, options });
    return Promise.resolve({ accepted: true } as T);
  };
  const reset = await submit(request);

  expect(calls).toEqual([
    {
      path: '/v1/support',
      options: {
        method: 'POST',
        body: JSON.stringify({
          name: 'Alex Customer',
          email: 'alex@example.test',
          subject: 'Scan question',
          message: 'I need help understanding the latest scan results.',
        }),
      },
    },
  ]);
  expect(reset).toHaveBeenCalledTimes(1);
  expect(JSON.stringify(renderer!.root.findByProps({ role: 'status' }).children)).toContain(
    'accepted for delivery',
  );
});

it('keeps the form honest when support delivery is unavailable', async () => {
  const reset = await submit(() =>
    Promise.reject(new Error('Your message was not sent. Please try again later.')),
  );

  expect(reset).not.toHaveBeenCalled();
  expect(JSON.stringify(renderer!.root.findByProps({ role: 'alert' }).children)).toContain(
    'not sent',
  );
  expect(renderer!.root.findAllByProps({ role: 'status' })).toHaveLength(0);
});
