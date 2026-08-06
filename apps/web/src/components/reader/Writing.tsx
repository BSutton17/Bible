import type { JobStatus } from '../../api/client';

/**
 * Shown while a chapter is being written.
 *
 * The stages are real pipeline steps reported by the server, not a timer
 * pretending to be progress. "Checking every verse reference" means the
 * validator is genuinely running, and "Fixing a few references" means it
 * genuinely rejected something — which is worth showing, because it is the app
 * being careful on the reader's behalf rather than a delay to apologise for.
 */

const ORDER: JobStatus['stage'][] = ['queued', 'reading', 'writing', 'checking', 'saving'];

export function Writing({ job, onRetry }: { job: JobStatus | null; onRetry: () => void }) {
  if (job?.stage === 'failed') {
    return (
      <div className="writing writing--failed" role="alert">
        <h2 className="writing__title">That didn&rsquo;t work</h2>
        <p className="writing__note">{job.error ?? 'The chapter could not be written.'}</p>
        <button type="button" className="writing__retry" onClick={onRetry}>
          Try again
        </button>
      </div>
    );
  }

  const stage = job?.stage ?? 'queued';
  // 'fixing' is a detour off the happy path, so it lights the 'checking' step
  // rather than adding a stage nobody was told to expect.
  const activeIndex = ORDER.indexOf(stage === 'fixing' ? 'checking' : stage);
  const seconds = job ? Math.round(job.elapsedMs / 1000) : 0;

  return (
    <div className="writing" role="status" aria-live="polite">
      <span className="writing__pulse" aria-hidden="true" />
      <h2 className="writing__title">{job?.message ?? 'Getting started'}…</h2>
      <p className="writing__note">
        This chapter is being written for the first time. It takes a minute or two, and then
        it&rsquo;s saved forever — nobody waits for it again.
      </p>

      <ol className="writing__steps">
        {ORDER.slice(1).map((step, index) => {
          const stepIndex = index + 1;
          const state =
            stepIndex < activeIndex ? 'done' : stepIndex === activeIndex ? 'active' : 'todo';
          return (
            <li key={step} className={`writing__step writing__step--${state}`}>
              {STEP_LABEL[step]}
              {step === 'checking' && stage === 'fixing' && (
                <span className="writing__aside"> — found something, fixing it</span>
              )}
            </li>
          );
        })}
      </ol>

      {seconds > 0 && <p className="writing__timer">{seconds}s</p>}
    </div>
  );
}

const STEP_LABEL: Record<JobStatus['stage'], string> = {
  queued: 'Waiting',
  reading: 'Reading the chapter',
  writing: 'Writing the companion',
  checking: 'Checking every verse reference',
  fixing: 'Fixing references',
  saving: 'Saving',
  done: 'Ready',
  failed: 'Failed',
};
