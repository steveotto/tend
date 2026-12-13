type Props = {
  title: string;
  message: string;
  classicUrl?: string;
};

export function StartupErrorScreen({ title, message, classicUrl }: Props) {
  return (
    <main className="startup-error" role="alert" aria-labelledby="startup-error-title">
      <div className="startup-error__content">
        <h1 id="startup-error-title">{title}</h1>
        <p>{message}</p>
        <button type="button" onClick={() => window.location.reload()}>Reload Tend</button>
        {classicUrl && <a href={classicUrl}>Open Tend Classic</a>}
      </div>
    </main>
  );
}
