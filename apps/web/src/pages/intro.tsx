import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';
import type { Session } from '@axis/contracts';
import { loadSession, post, queryClient, SESSION_KEY } from '../api';
import { Wordmark } from '../ui/logo';
import SIZES from './intro-sizes.json' with { type: 'json' };

const CODE = 'https://github.com/Rimon-Devop/AXIS-Commerce';

/** Pictures come from tests/e2e/capture-intro.ts, which places this order in the running app. */
const STEPS: { title: string; text: string; picture: string; alt: string }[] = [
  {
    title: 'A visitor pays in the shop',
    text: 'The price is worked out again on the server. If it changed since the visitor saw it, they are asked first. The payment is simulated.',
    picture: 'checkout',
    alt: 'Checkout summary: two stoneware mugs, shipping and tax, 57.84 dollars in total.',
  },
  {
    title: 'The order arrives with its stock on hold',
    text: 'Order, reservation and history are written together or not at all. Two people cannot buy the last mug.',
    picture: 'order',
    alt: 'The same order in AXIS, confirmed, paid and not yet sent.',
  },
  {
    title: 'The stock ledger says why the number moved',
    text: 'Every reservation, delivery and correction is its own line. Adding them up gives the stock on the shelf, and AXIS checks that it does.',
    picture: 'ledger',
    alt: 'Stock movements, with the two mugs reserved for this order on the first line.',
  },
  {
    title: 'One purchase is counted once',
    text: 'The browser and the server both report the sale. AXIS joins the two reports and shows who agreed to what. Events stay here: the Meta delivery is a simulation.',
    picture: 'event',
    alt: 'The purchase event, received from server and browser, with consent and both destinations.',
  },
  {
    title: 'Somebody packs it',
    text: 'Sending the items lowers the stock and completes the order. Anyone on the team can read what happened, when and by whom.',
    picture: 'history',
    alt: 'Order history: placed, paid and two units sent.',
  },
];

const HONEST: [string, string][] = [
  [
    'Real',
    'Database, sign-in, roles, stock rules, reports, background worker, every figure on screen',
  ],
  ['Simulated', 'Payments and refunds, the second shop, parcel numbers, deliveries to Meta'],
  ['Invented', 'Tarnwood, its products, customers and orders'],
  ['Not connected', 'WooCommerce, Shopify, ad accounts, email'],
];

export function Intro() {
  return (
    <div className="overflow-x-clip bg-panel text-base">
      <title>AXIS Commerce: orders, stock and tracking in one place</title>
      <div className="on-dark bg-nav text-nav-text">
        <header className="mx-auto flex max-w-[1240px] items-center justify-between px-5 py-4 sm:px-10 sm:py-6">
          <Wordmark />
          <nav aria-label="Start page" className="-mr-3 flex">
            <a className="inline-flex min-h-11 items-center px-3 hover:text-white" href={CODE}>
              Code
            </a>
            <Link className="inline-flex min-h-11 items-center px-3 hover:text-white" to="/login">
              Sign in
            </Link>
          </nav>
        </header>
        <div className="mx-auto max-w-[1240px] px-5 pt-10 sm:px-10 sm:pt-16">
          <h1 className="max-w-[17ch] text-[clamp(38px,6.4vw,84px)] leading-[1.02] font-extrabold tracking-[-0.035em] text-balance text-white">
            Orders, stock and tracking that agree
          </h1>
          <div className="mt-7 grid gap-x-16 gap-y-7 md:grid-cols-[1fr_auto] md:items-end">
            <p className="max-w-[56ch] text-[17px] leading-relaxed sm:text-lg">
              AXIS is a back office for shops that sell in more than one place. Order something in
              the demo shop and follow it to the packing table.
            </p>
            <Entry />
          </div>
          <Axis />
          <Picture
            name="overview"
            alt="The AXIS overview: sales of the month, a chart with the days on which problems began, and what needs attention."
            eager
          />
        </div>
      </div>

      <main>
        <section className="mx-auto max-w-[1240px] px-5 pt-16 sm:px-10 sm:pt-28">
          <h2 className="max-w-[20ch] text-[clamp(28px,3.6vw,46px)] leading-[1.08] tracking-[-0.025em] text-balance">
            One order, followed through the system
          </h2>
          <ol className="relative mt-10 sm:mt-16">
            <span aria-hidden className="absolute inset-y-0 left-0 w-px bg-rule" />
            {STEPS.map((step) => (
              <li
                key={step.picture}
                className="relative grid gap-x-14 gap-y-5 pb-14 pl-7 last:pb-0 sm:pb-24 sm:pl-14 md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]"
              >
                <span aria-hidden className="absolute top-3.5 left-0 h-0.5 w-4 bg-series sm:w-8" />
                <div>
                  <h3 className="max-w-[22ch] font-display text-[21px] leading-snug font-bold tracking-[-0.012em] sm:text-2xl">
                    {step.title}
                  </h3>
                  <p className="mt-3 max-w-[48ch] leading-relaxed text-muted">{step.text}</p>
                </div>
                <Picture
                  name={step.picture}
                  alt={step.alt}
                  className={`border border-line ${step.picture === 'event' ? 'md:max-w-[460px]' : ''}`}
                />
              </li>
            ))}
          </ol>
        </section>

        <section className="mx-auto mt-20 grid max-w-[1240px] items-center gap-x-14 gap-y-10 px-5 sm:mt-32 sm:px-10 md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
          <div>
            <h2 className="max-w-[16ch] text-[clamp(28px,3.6vw,46px)] leading-[1.08] tracking-[-0.025em] text-balance">
              The same work on a phone
            </h2>
            <p className="mt-4 max-w-[46ch] leading-relaxed text-muted">
              Tables turn into lists, filters move into a sheet, and everything stays within reach
              of a thumb or a keyboard.
            </p>
          </div>
          <img
            src="/intro/phone-orders.webp"
            width={780}
            height={1688}
            loading="lazy"
            alt="The order list on a phone, with totals, payment and delivery states."
            className="mx-auto h-auto w-full max-w-[300px] rounded-[28px] border-[6px] border-nav"
          />
        </section>

        <section className="mt-20 bg-canvas py-16 sm:mt-32 sm:py-24">
          <div className="mx-auto max-w-[1240px] px-5 sm:px-10">
            <h2 className="text-[clamp(28px,3.6vw,46px)] leading-[1.08] tracking-[-0.025em]">
              What is real here
            </h2>
            <p className="mt-4 max-w-[60ch] leading-relaxed text-muted">
              AXIS is an independent concept, not a client project. No real shop or person is behind
              the numbers.
            </p>
            <dl className="mt-9 border-t border-rule">
              {HONEST.map(([name, what]) => (
                <div
                  key={name}
                  className="grid gap-x-8 gap-y-1 border-b border-line py-4 sm:grid-cols-[180px_1fr]"
                >
                  <dt className="font-semibold">{name}</dt>
                  <dd className="text-muted">{what}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>
      </main>

      <footer className="on-dark bg-nav text-nav-text">
        <div className="mx-auto max-w-[1240px] px-5 py-14 sm:px-10 sm:py-20">
          <p className="max-w-[24ch] font-display text-[clamp(24px,3vw,38px)] leading-tight font-bold tracking-[-0.02em] text-white">
            Your copy of the demo is yours to change.
          </p>
          <div className="mt-7">
            <Entry />
          </div>
          <p className="mt-14 text-[15px]">
            A project by Noor Sikder Rimon.{' '}
            <a className="text-white underline underline-offset-4" href={CODE}>
              Read the code and the documentation
            </a>
          </p>
        </div>
      </footer>
    </div>
  );
}

function Entry() {
  const navigate = useNavigate();
  const open = useMutation({
    // Somebody already signed in keeps their session.
    mutationFn: async () => (await loadSession()) ?? (await post<Session>('/demo/sessions')),
    onSuccess: (session) => {
      queryClient.setQueryData(SESSION_KEY, session);
      void navigate(`/app/${session.workspaces[0]?.slug ?? ''}`);
    },
  });
  return (
    <div>
      <div className="flex flex-wrap gap-3">
        <Action>
          <button
            type="button"
            disabled={open.isPending}
            onClick={() => open.mutate()}
            className="min-h-12 w-full rounded-control bg-white px-6 font-semibold text-ink hover:bg-brand-tint disabled:opacity-70"
          >
            {open.isPending ? 'Opening…' : 'Open the demo'}
          </button>
        </Action>
        <Action>
          <Link
            to="/shop/tarnwood-home"
            className="inline-flex min-h-12 w-full items-center justify-center rounded-control border border-nav-muted px-6 font-semibold text-white hover:bg-nav-raised"
          >
            Visit the demo shop
          </Link>
        </Action>
      </div>
      {open.isError && (
        <p role="alert" className="mt-3 text-white">
          {open.error.message}
        </p>
      )}
    </div>
  );
}
const Action = ({ children }: { children: ReactNode }) => (
  <div className="max-sm:flex-1 max-sm:basis-52">{children}</div>
);

/** The line of the AXIS mark. The picture of the product stands on it. */
function Axis() {
  return (
    <div aria-hidden className="relative mt-14 h-4 sm:mt-20">
      <span className="draws absolute bottom-0 left-[-100vw] h-0.5 w-[300vw] bg-nav-tick" />
      {[0, 25, 50, 75].map((left) => (
        <span
          key={left}
          className="absolute bottom-0 h-3 w-px bg-nav-tick"
          style={{ left: `${left}%` }}
        />
      ))}
      <span className="absolute right-0 bottom-0 h-3 w-px bg-nav-tick" />
    </div>
  );
}

type Name = keyof typeof SIZES;
/** Phones get their own picture, taken on a phone-sized screen, so its text stays readable. */
function Picture(props: { name: string; alt: string; eager?: boolean; className?: string }) {
  const { name, alt, eager, className = '' } = props;
  const [width, height] = SIZES[name as Name] as [number, number];
  const [phoneWidth, phoneHeight] = SIZES[`${name}-m` as Name] as [number, number];
  return (
    <picture className="block self-start">
      <source
        media="(max-width: 699px)"
        srcSet={`/intro/${name}-m.webp`}
        width={phoneWidth}
        height={phoneHeight}
      />
      <img
        src={`/intro/${name}.webp`}
        {...(eager
          ? {
              fetchPriority: 'high',
              srcSet: '/intro/overview-half.webp 1200w, /intro/overview.webp 2160w',
              sizes: '(min-width: 1240px) 1160px, calc(100vw - 80px)',
            }
          : { loading: 'lazy' })}
        width={width}
        height={height}
        alt={alt}
        className={`block h-auto w-full ${className}`}
      />
    </picture>
  );
}
