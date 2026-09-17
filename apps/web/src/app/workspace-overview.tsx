interface OverviewData {
  sites: { active: number; unverified: number };
  scans: { active: number; recentFailures: number; recentPartial: number };
  issues: { open: number; regressed: number; fixed: number };
}

export function WorkspaceOverview({ data }: { data: OverviewData }) {
  // Show onboarding checklist when there are no active sites
  if (data.sites.active === 0) {
    return (
      <section className="workspace-overview" aria-label="Onboarding checklist">
        <h2>Welcome to AccessPulse</h2>
        <ol className="onboarding-steps">
          <li>
            <h3>Add your first website</h3>
            <p>
              Enter your website's URL and give it a name in your workspace. We'll guide you through
              verifying ownership so we can safely scan your public pages.
            </p>
          </li>
          <li>
            <h3>Verify domain ownership</h3>
            <p>
              Add a unique, time-limited meta tag to your website's HTML head. This proves you own
              the domain and authorizes AccessPulse to scan your site. The tag is automatically
              checked and expires after 60 minutes for security.
            </p>
          </li>
          <li>
            <h3>Run your first scan</h3>
            <p>
              Our bounded scanner crawls your same-origin public pages, runs accessibility tests,
              and captures screenshot evidence—never submitting forms or using credentials. Schedule
              regular rescans to track progress over time.
            </p>
          </li>
        </ol>

        <div className="onboarding-actions">
          <button
            className="primary-button"
            onClick={() => {
              // This would need to be connected to the navigation context
              // For now, we'll rely on the user knowing to navigate to Sites
            }}
          >
            Add your first website
          </button>
        </div>
      </section>
    );
  }

  const priorities = [
    ...(data.sites.unverified
      ? [
          {
            title: `${data.sites.unverified} website${data.sites.unverified === 1 ? '' : 's'} awaiting verification`,
            detail: 'Confirm ownership to unlock scanning.',
            href: '#sites',
            action: 'Verify websites',
          },
        ]
      : []),
    ...(data.issues.regressed
      ? [
          {
            title: `${data.issues.regressed} problem${data.issues.regressed === 1 ? ' has' : 's have'} returned`,
            detail: 'A later scan detected a previously fixed problem.',
            href: '#issues',
            action: 'Review problems',
          },
        ]
      : []),
    ...(data.scans.recentFailures + data.scans.recentPartial
      ? [
          {
            title: 'Some recent scans need attention',
            detail: `${data.scans.recentFailures} failed and ${data.scans.recentPartial} partial scans in the last 30 days. Missing findings may reflect incomplete coverage.`,
            href: '#scans',
            action: 'Review scan coverage',
          },
        ]
      : []),
    ...(data.issues.open
      ? [
          {
            title: `${data.issues.open} open problem${data.issues.open === 1 ? '' : 's'}`,
            detail: 'Start with the most severe barriers and use the fix guidance.',
            href: '#issues',
            action: 'See what to fix',
          },
        ]
      : []),
  ];
  return (
    <section className="workspace-overview" aria-label="Workspace priorities">
      <h2>What needs attention</h2>
      {priorities.length ? (
        <ul className="attention-list">
          {priorities.map((item) => (
            <li key={item.title}>
              <div>
                <h3>{item.title}</h3>
                <p>{item.detail}</p>
              </div>
              <a href={item.href}>{item.action}</a>
            </li>
          ))}
        </ul>
      ) : (
        <p>
          {data.sites.active
            ? 'No open problems are currently recorded. Keep scanning after website changes and complete the human checks.'
            : 'Add a website, verify ownership, and run a scan to discover what needs fixing.'}
        </p>
      )}
      {data.sites.active ? (
        <>
          <dl className="overview-totals" aria-label="Organization summary">
            <div>
              <dt>Open problems</dt>
              <dd>{data.issues.open}</dd>
            </div>
            <div>
              <dt>Returned problems</dt>
              <dd>{data.issues.regressed}</dd>
            </div>
            <div>
              <dt>Tracked as fixed</dt>
              <dd>{data.issues.fixed}</dd>
            </div>
            <div>
              <dt>Scans in progress</dt>
              <dd>{data.scans.active}</dd>
            </div>
          </dl>
          <p className="human-review-reminder">
            Automation cannot evaluate every barrier.{' '}
            <a href="#manual-review">Continue human checks</a>
          </p>
        </>
      ) : null}
    </section>
  );
}
