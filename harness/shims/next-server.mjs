export const after = (job) => { Promise.resolve().then(typeof job === 'function' ? job : () => job).catch((e) => console.error('after', e)); };
export const NextResponse = Response;
