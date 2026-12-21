let token = sessionStorage.getItem('krikbuzz:token');
export const setToken = value => {
  token = value;
  if (value) sessionStorage.setItem('krikbuzz:token', value); else sessionStorage.removeItem('krikbuzz:token');
};
export const hasToken = () => Boolean(token);
export async function api(path, body) {
  const response = await fetch(`/api${path}`, { method: body === undefined ? 'GET' : 'POST',
    headers: { ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(12000),
  });
  const data = await response.json();
  if (!response.ok) { const error = new Error(data.error || 'Something went wrong. Please try again.'); error.status = response.status; throw error; }
  return data;
}
