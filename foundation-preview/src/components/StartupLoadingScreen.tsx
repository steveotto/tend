export function StartupLoadingScreen() {
  return (
    <main className="startup-loading" data-startup-loading="">
      <div className="startup-loading__content">
        <img
          className="startup-loading__logo"
          src="/brand/tend-logo.png"
          alt="Tend"
          width="202"
          height="84"
          fetchPriority="high"
          decoding="async"
        />
        <p className="startup-loading__tagline">Tend to what matters.</p>
        <p className="startup-loading__status" role="status" aria-live="polite" aria-atomic="true">
          <span>Getting things ready</span>
          <span className="startup-loading__dots" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
        </p>
      </div>
      <div className="startup-loading__failure" hidden role="alert" aria-live="assertive">
        <p>Tend couldn’t start. Reload this page to try again.</p>
        <a href="">Reload Tend</a>
      </div>
    </main>
  );
}
