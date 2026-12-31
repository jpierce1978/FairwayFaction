import { renderRouter, fireEvent, waitFor } from 'expo-router/testing-library';

jest.mock('../src/global.css', () => ({}));
jest.mock('expo-crypto', () => ({ randomUUID: () => jest.requireActual('crypto').randomUUID() }));
jest.mock('@/infrastructure/database/sqlite/expoAdapter', () => ({
  openExpoDatabase: async () =>
    jest.requireActual('./helpers/nodeSqlite').createNodeSqliteDatabase(),
}));

/** Runs the real route tree and providers; only the native database and UUID source are replaced. */
async function launch() {
  const view = await renderRouter('./src/app', { initialUrl: '/' });
  return { nav: view, view };
}

type View = Awaited<ReturnType<typeof launch>>['view'];

async function createAccountFromWelcome(view: View) {
  await fireEvent.press(await view.findByRole('button', { name: 'Get Started' }));
  await fireEvent.changeText(await view.findByLabelText('Email'), 'golfer@example.com');
  await fireEvent.changeText(view.getByLabelText('Password'), 'testing123');
  await fireEvent.press(view.getByRole('button', { name: 'Create Account' }));
  await fireEvent.changeText(await view.findByLabelText('Name'), 'Test Golfer');
  await fireEvent.changeText(view.getByLabelText('Display name'), 'Tester');
  await fireEvent.press(view.getByRole('button', { name: 'Continue' }));
}

describe('first launch', () => {
  it('opens Welcome, and existing users can reach Sign In', async () => {
    const { view, nav } = await launch();
    expect(await view.findByRole('button', { name: 'Get Started' })).toBeTruthy();
    expect(nav).toHavePathname('/welcome');
    await fireEvent.press(view.getByRole('button', { name: 'I already have an account' }));
    expect(nav).toHavePathname('/sign-in');
  });

  it('leads a new user from Welcome into the app, and returns there after signing out', async () => {
    const { view, nav } = await launch();
    await createAccountFromWelcome(view);
    await fireEvent.press(await view.findByRole('button', { name: /Me/ }));
    expect(nav).toHavePathname('/me');
    await fireEvent.press(await view.findByRole('button', { name: 'Sign Out' }));
    await waitFor(() => expect(nav).toHavePathname('/welcome'));
  });
});
