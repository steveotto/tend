import { Fragment, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { MoneyGoalDialog } from './MoneyGoalDialog.tsx';
import { HealthScoreInfoButton } from './HealthScoreBreakdown.tsx';
import { useScrollLock } from '../hooks/useScrollLock.ts';
import { AnchoredPopover } from './AnchoredPopover.tsx';
import { NumericControl } from './NumericControl.tsx';
import { PersonBadge } from './PersonBadge.tsx';
import { StrengthExerciseResults } from './StrengthExerciseResults.tsx';
import { StrengthRhythmCompletionPicker } from './StrengthRhythmCompletionPicker.tsx';
import {
  addStrengthSessionSet,
  confirmStrengthSessionSet,
  convertStrengthLoad,
  correctStrengthSessionSet,
  correctStrengthSessionDuration,
  finishStrengthGuidedSession,
  finishStrengthWarmupTimer,
  hasPerformedStrengthSessionSet,
  isStrengthAddedLoadExercise,
  moveStrengthSessionToSet,
  moveStrengthSessionToWarmup,
  completeStrengthSessionRestTimer,
  confirmStrengthSessionDuration,
  pauseStrengthSessionRestTimer,
  pauseStrengthExerciseTimer,
  pauseStrengthWarmupTimer,
  resetStrengthSessionRestTimer,
  resumeStrengthSessionRestTimer,
  resumeStrengthWarmupTimer,
  selectPreviousStrengthSetValues,
  selectNextStrengthSessionSet,
  selectStrengthExerciseTimerElapsedMilliseconds,
  selectStrengthWarmupRemainingMilliseconds,
  setStrengthSessionAutoStartRest,
  setStrengthGuidedSessionRestPreference,
  setStrengthSessionRestDuration,
  skipStrengthWarmupTimer,
  skipStrengthSessionSet,
  defaultStrengthWarmupDurationMinutes,
  strengthPerSideSetLabel,
  startStrengthWarmupTimer,
  startStrengthSessionRestTimer,
  startStrengthExerciseTimer,
  resetStrengthExerciseTimer,
  updateStrengthGuidedExerciseNotes,
  updateStrengthGuidedSession,
  updateStrengthGuidedSessionRhythm
} from '../domain/strength.ts';
import type {
  StrengthGuidedSessionDraft,
  StrengthLoad,
  StrengthLoadMeaning,
  StrengthPlannedSet,
  StrengthSessionRestTimer,
  StrengthSavedWorkout,
  StrengthSettings,
  StrengthWarmupTimer,
  StrengthWorkoutLog
} from '../domain/strength.ts';
import { localDateTimeInZone } from '../domain/rhythm-completion.ts';
import type { DatedRhythmCompletion } from '../domain/rhythm-completion.ts';
import {
  selectStrengthWorkoutRhythmOptions
} from '../domain/strength-rhythm-linking.ts';
import type { StrengthRhythmSetting } from '../domain/strength-rhythm-linking.ts';
import { syntheticPeople } from '../domain/preview-data.ts';
import type { PersonPreview, RhythmPreview } from '../domain/preview-data.ts';

type Props = {
  people?: readonly PersonPreview[];
  rhythms: readonly StrengthRhythmSetting[];
  archivedRhythms?: readonly RhythmPreview[];
  datedRhythmCompletions: readonly DatedRhythmCompletion[];
  session: StrengthGuidedSessionDraft;
  workouts: readonly StrengthWorkoutLog[];
  savedWorkouts?: readonly StrengthSavedWorkout[];
  settings: Pick<StrengthSettings, 'betweenSetRestSeconds'>;
  preferredWeightUnit?: 'lb' | 'kg';
  onChange: (session: StrengthGuidedSessionDraft) => string | null;
  onFinish: (log: StrengthWorkoutLog) => string | null;
  onApplyCustomRestDuration: (
    session: StrengthGuidedSessionDraft,
    durationSeconds: number,
    exerciseId: string,
    supersetGroupId?: string
  ) => { applied: boolean; message?: string };
  onDiscard: () => string | null;
  onClose: () => void;
  onEditExerciseDetails: (exerciseId: string, opener: HTMLButtonElement) => void;
};

type SetInput = {
  reps: string;
  durationMinutes: string;
  durationSeconds: string;
  load: string;
  meaning: string;
  unit: 'lb' | 'kg';
  loadSource: 'carried' | 'confirmed' | 'fallback' | 'user';
};

const LOAD_MEANING_ERROR = 'Choose a load meaning in Exercise details before logging this exercise.';
const INVALID_LOAD_ERROR = 'Enter a valid load value, or leave it blank.';

export function StrengthGuidedSessionDialog({
  people = syntheticPeople,
  rhythms,
  archivedRhythms = [],
  datedRhythmCompletions,
  session,
  workouts,
  savedWorkouts = [],
  preferredWeightUnit = 'lb',
  onChange,
  onFinish,
  onApplyCustomRestDuration,
  onDiscard,
  onClose,
  onEditExerciseDetails
}: Props) {
  const [reviewing, setReviewing] = useState(false);
  const [reviewDateEditorOpen, setReviewDateEditorOpen] = useState(false);
  const [confirmingDiscard, setConfirmingDiscard] = useState(false);
  useScrollLock(true);
  const [timerOptionsOpen, setTimerOptionsOpen] = useState(false);
  const [exerciseMenuOpen, setExerciseMenuOpen] = useState(false);
  const [exerciseDetailsOpen, setExerciseDetailsOpen] = useState(false);
  const [notesOpen, setNotesOpen] = useState(false);
  const [exerciseNotesDraft, setExerciseNotesDraft] = useState('');
  const [workoutNotesDraft, setWorkoutNotesDraft] = useState('');
  const [customRestMinutes, setCustomRestMinutes] = useState('0');
  const [customRestSeconds, setCustomRestSeconds] = useState('0');
  const [restDurationDraft, setRestDurationDraft] = useState<number | null>(null);
  const [restDurationSource, setRestDurationSource] = useState<'preset' | 'custom'>('preset');
  const [workoutOnlySelected, setWorkoutOnlySelected] = useState(!session.rhythmId);
  const [autoStartRestDraft, setAutoStartRestDraft] = useState(false);
  const [soundDraftEnabled, setSoundDraftEnabled] = useState(false);
  const [error, setError] = useState('');
  const workoutRhythmSelectionRef = useRef<HTMLFieldSetElement | null>(null);
  const exerciseDetailsButtonRef = useRef<HTMLButtonElement | null>(null);
  const exerciseDetailsDialogId = useId();
  const exerciseDetailsTitleId = `${exerciseDetailsDialogId}-title`;
  const finishingRef = useRef(false);
  const exercise = session.exercises[session.currentExerciseIndex]!;
  const isWarmup = session.includeWarmup === true && session.currentItem === 'warmup';
  const warmupDurationMinutes = session.warmupDurationMinutes ?? defaultStrengthWarmupDurationMinutes;
  const warmupDurationMilliseconds = warmupDurationMinutes * 60 * 1000;
  const sequenceLength = session.exercises.length + (session.includeWarmup === true ? 1 : 0);
  const sequenceIndex = isWarmup ? 0 : session.currentExerciseIndex + (session.includeWarmup === true ? 1 : 0);
  const setIndex = exercise.sets.findIndex(set => set.id === session.currentSetId);
  const set = exercise.sets[setIndex]!;
  const isTimedSet = set.measurement?.kind === 'duration';
  const isPerSideSet = set.label === strengthPerSideSetLabel;
  const targetDurationSeconds = set.measurement?.kind === 'duration' ? set.measurement.targetDurationSeconds : 0;
  const exerciseTimer = session.exerciseTimer ?? { status: 'idle' as const, elapsedMilliseconds: 0 };
  const timerExerciseId = exerciseTimer.status === 'idle' ? undefined : exerciseTimer.exerciseId;
  const timerSetId = exerciseTimer.status === 'idle' ? undefined : exerciseTimer.setId;
  const timerMatchesCurrentSet = timerExerciseId === undefined
    || timerExerciseId === exercise.id && timerSetId === set.id;
  const timerExercise = session.exercises.find(item => item.id === timerExerciseId);
  const timerSetIndex = timerExercise?.sets.findIndex(item => item.id === timerSetId) ?? -1;
  const previous = selectPreviousStrengthSetValues(workouts, session, exercise.id, setIndex);
  const previousWorkoutLoad = previousPerformedLoad(previous, exercise.id, setIndex);
  const lastSet = useMemo(() => session.exercises
    .flatMap(item => item.sets
      .filter(setItem => setItem.status === 'performed')
      .map(setItem => ({ exercise: item, set: setItem })))
    .sort((left, right) => right.set.confirmedAt.localeCompare(left.set.confirmedAt))[0], [session.exercises]);
  const timeFields = localSessionDateTime(session);
  const rhythmOptions = useMemo(() => selectStrengthWorkoutRhythmOptions(
    rhythms,
    archivedRhythms,
    datedRhythmCompletions,
    session.date,
    session.templateId,
    session.rhythmId,
    workouts,
    savedWorkouts,
    session.rhythmId
  ), [archivedRhythms, datedRhythmCompletions, rhythms, savedWorkouts, session.date, session.rhythmId, session.templateId, workouts]);
  const currentInputKey = sessionInputKey(exercise.id, set.id);
  const currentWorkoutLoad = latestPerformedLoad(session, exercise.id, exercise.loadMeaning, preferredWeightUnit);
  const initialInput = () => createInput(
    set, previous, preferredWeightUnit, exercise.loadMeaning, previousWorkoutLoad, currentWorkoutLoad
  );
  const [input, setInput] = useState<SetInput>(initialInput);
  const restTimer: StrengthSessionRestTimer = session.restTimer
    ?? { status: 'idle', durationSeconds: exercise.restDurationSeconds };
  const warmupTimer = useMemo<StrengthWarmupTimer>(
    () => session.warmupTimer ?? { status: 'idle' },
    [session.warmupTimer]
  );
  const runningDeadline = restTimer.status === 'running' ? restTimer.deadlineAt : null;
  const [remainingMilliseconds, setRemainingMilliseconds] = useState(() => restTimerMilliseconds(restTimer));
  const [warmupRemainingMilliseconds, setWarmupRemainingMilliseconds] = useState(() =>
    selectStrengthWarmupRemainingMilliseconds(
      warmupTimer, new Date().toISOString(), warmupDurationMilliseconds
    ) ?? warmupDurationMilliseconds
  );
  const [exerciseElapsedMilliseconds, setExerciseElapsedMilliseconds] = useState(() =>
    selectStrengthExerciseTimerElapsedMilliseconds(exerciseTimer, new Date().toISOString()) ?? 0
  );
  const [soundEnabled, setSoundEnabled] = useState(false);
  const [soundMessage, setSoundMessage] = useState('');
  const [alertPlaying, setAlertPlaying] = useState(false);
  const [timerAnnouncement, setTimerAnnouncement] = useState('');
  const [copyConfirmation, setCopyConfirmation] = useState<'previous-set' | 'last-workout' | null>(null);
  const timerOptionsButtonRef = useRef<HTMLButtonElement>(null);
  const timerOptionsWasOpenRef = useRef(false);
  const exerciseMenuButtonRef = useRef<HTMLButtonElement>(null);
  const notesButtonRef = useRef<HTMLButtonElement>(null);
  const setInputDraftsRef = useRef(new Map<string, SetInput>());
  const editedSetInputKeysRef = useRef(new Set<string>());
  const copyConfirmationTimeoutRef = useRef<number | null>(null);
  const notesWasOpenRef = useRef(false);
  const audioContextRef = useRef<AudioContext | null>(null);
  const alertOscillatorsRef = useRef<Set<OscillatorNode>>(new Set());
  const alertIntervalRef = useRef<number | null>(null);
  const alertableDeadlineRef = useRef<string | null>(null);
  const expiryHandledRef = useRef<string | null>(null);
  const warmupExpiryHandledRef = useRef<string | null>(null);
  const timerWasHiddenRef = useRef(document.visibilityState === 'hidden');

  useEffect(() => {
    setInput(setInputDraftsRef.current.get(currentInputKey)
      ?? createInput(
        set,
        previous,
        preferredWeightUnit,
        exercise.loadMeaning,
        previousWorkoutLoad,
        currentWorkoutLoad,
        latestPerformedSet(session, exercise.id),
        isOrdinaryWorkingSet(set, isTimedSet)
      ));
  }, [currentInputKey, session.currentExerciseIndex, session.currentSetId, exercise.loadMeaning]);

  useEffect(() => {
    if (editedSetInputKeysRef.current.has(currentInputKey)) return;
    const next = createInput(
      set,
      previous,
      preferredWeightUnit,
      exercise.loadMeaning,
      previousWorkoutLoad,
      currentWorkoutLoad,
      latestPerformedSet(session, exercise.id),
      isOrdinaryWorkingSet(set, isTimedSet)
    );
    setInputDraftsRef.current.set(currentInputKey, next);
    setInput(next);
  }, [currentInputKey, exercise.id, exercise.loadMeaning, isTimedSet, preferredWeightUnit,
    session.date, session.exercises, session.templateId, workouts]);

  useEffect(() => () => {
    if (copyConfirmationTimeoutRef.current !== null) {
      window.clearTimeout(copyConfirmationTimeoutRef.current);
    }
  }, []);

  useEffect(() => {
    if (notesOpen) {
      notesWasOpenRef.current = true;
      setExerciseNotesDraft(exercise.notes ?? '');
      setWorkoutNotesDraft(session.notes ?? '');
    } else if (notesWasOpenRef.current) {
      notesWasOpenRef.current = false;
      notesButtonRef.current?.focus({ preventScroll: true });
    }
  }, [notesOpen, exercise.id]);

  useEffect(() => {
    setCustomRestMinutes(String(Math.floor(restTimer.durationSeconds / 60)));
    setCustomRestSeconds(String(restTimer.durationSeconds % 60));
    if (restTimer.status !== 'running') {
      setRemainingMilliseconds(restTimerMilliseconds(restTimer));
    }
  }, [restTimer.status, restTimer.durationSeconds, runningDeadline,
    restTimer.status === 'paused' ? restTimer.remainingMilliseconds : null]);

  useEffect(() => {
    if (timerOptionsOpen) {
      timerOptionsWasOpenRef.current = true;
    } else if (timerOptionsWasOpenRef.current) {
      timerOptionsWasOpenRef.current = false;
      timerOptionsButtonRef.current?.focus({ preventScroll: true });
    }
  }, [timerOptionsOpen]);

  useEffect(() => {
    const refresh = () => setExerciseElapsedMilliseconds(
      selectStrengthExerciseTimerElapsedMilliseconds(exerciseTimer, new Date().toISOString()) ?? 0
    );
    refresh();
    if (exerciseTimer.status !== 'running') return;
    const interval = window.setInterval(refresh, 200);
    return () => window.clearInterval(interval);
  }, [exerciseTimer]);

  useEffect(() => {
    if (!runningDeadline) return;
    const deadlineAt = runningDeadline;
    let lastClockCheck = Date.now();
    const refresh = () => {
      const now = Date.now();
      const remaining = Math.max(0, Date.parse(deadlineAt) - now);
      setRemainingMilliseconds(remaining);
      if (document.visibilityState === 'hidden') timerWasHiddenRef.current = true;
      if (remaining === 0 && expiryHandledRef.current !== deadlineAt) {
        expiryHandledRef.current = deadlineAt;
        const isStale = timerWasHiddenRef.current
          || document.visibilityState !== 'visible'
          || now - lastClockCheck > 2000;
        const canAnnounce = alertableDeadlineRef.current === deadlineAt && !isStale;
        const result = completeStrengthSessionRestTimer(session, new Date(now).toISOString());
        if (!result.valid) {
          setError(result.error);
        } else {
          const saveError = onChange(result.session);
          if (saveError) {
            setError(saveError);
          } else if (canAnnounce) {
            setTimerAnnouncement('Rest complete.');
            if (soundEnabled) playRestAlert();
          }
        }
      }
      lastClockCheck = now;
    };
    const interval = window.setInterval(refresh, 200);
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('focus', refresh);
    refresh();
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, [runningDeadline, session, onChange, soundEnabled]);

  useEffect(() => {
    const refresh = () => {
      const now = new Date().toISOString();
      const remaining = selectStrengthWarmupRemainingMilliseconds(
        warmupTimer, now, warmupDurationMilliseconds
      );
      setWarmupRemainingMilliseconds(remaining ?? 0);
      if (warmupTimer.status !== 'running' || remaining !== 0
        || warmupExpiryHandledRef.current === warmupTimer.deadlineAt) return;
      warmupExpiryHandledRef.current = warmupTimer.deadlineAt;
      const result = finishStrengthWarmupTimer(session);
      if (!result.valid) {
        setError(result.error);
        return;
      }
      const saveError = onChange(result.session);
      if (saveError) setError(saveError);
    };
    refresh();
    if (warmupTimer.status !== 'running') return;
    const interval = window.setInterval(refresh, 200);
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, [session, warmupTimer, warmupDurationMilliseconds, onChange]);

  useEffect(() => () => {
    if (alertIntervalRef.current !== null) window.clearInterval(alertIntervalRef.current);
    alertIntervalRef.current = null;
    for (const oscillator of alertOscillatorsRef.current) {
      oscillator.onended = null;
      try { oscillator.stop(); } catch { /* The oscillator may already have ended. */ }
      oscillator.disconnect();
    }
    alertOscillatorsRef.current.clear();
    const context = audioContextRef.current;
    audioContextRef.current = null;
    if (context && context.state !== 'closed') void context.close();
  }, []);

  function apply(next: StrengthGuidedSessionDraft) {
    const saveError = onChange(next);
    setError(saveError ?? '');
    if (!saveError) {
      afterRestTimerChange(next);
      if (!next.exercises.some(item => item.sets.some(setItem => setItem.status === 'pending'))) {
        silenceRestAlert();
        alertableDeadlineRef.current = null;
        expiryHandledRef.current = null;
        setTimerAnnouncement('');
      }
    }
    return !saveError;
  }

  function startWarmup() {
    const result = startStrengthWarmupTimer(session, new Date().toISOString());
    if (!result.valid) setError(result.error);
    else apply(result.session);
  }

  function pauseOrResumeWarmup() {
    const result = warmupTimer.status === 'paused'
      ? resumeStrengthWarmupTimer(session, new Date().toISOString())
      : pauseStrengthWarmupTimer(session, new Date().toISOString());
    if (!result.valid) setError(result.error);
    else apply(result.session);
  }

  function finishWarmup() {
    const result = finishStrengthWarmupTimer(session);
    if (!result.valid) setError(result.error);
    else apply(result.session);
  }

  function skipWarmup() {
    const result = skipStrengthWarmupTimer(session);
    if (!result.valid) setError(result.error);
    else apply(result.session);
  }

  function selectWorkoutRhythm(rhythmId?: string) {
    const completionId = rhythmId
      ? session.completionId ?? `strength-completion-${globalThis.crypto.randomUUID()}`
      : undefined;
    const result = updateStrengthGuidedSessionRhythm(session, rhythmId, completionId);
    if (!result.valid) {
      setError(result.error);
      return;
    }
    if (rhythmId) setWorkoutOnlySelected(false);
    apply(result.session);
  }

  function chooseWorkoutOnly(selected: boolean) {
    setWorkoutOnlySelected(selected);
    setError('');
    if (selected) selectWorkoutRhythm(undefined);
  }

  function playRestAlert() {
    const context = audioContextRef.current;
    if (!context || context.state !== 'running') {
      setSoundMessage('Rest complete. Sound is unavailable or suspended; the visual alert remains available.');
      return;
    }
    if (alertIntervalRef.current !== null) return;
    try {
      const chime = () => {
        if (context.state !== 'running') return;
        [659.25, 783.99].forEach((frequency, index) => {
          const oscillator = context.createOscillator();
          const gain = context.createGain();
          const startAt = context.currentTime + index * 0.28;
          oscillator.type = 'sine';
          oscillator.frequency.value = frequency;
          gain.gain.setValueAtTime(0.0001, startAt);
          gain.gain.linearRampToValueAtTime(0.035, startAt + 0.025);
          gain.gain.exponentialRampToValueAtTime(0.0001, startAt + 0.24);
          oscillator.connect(gain);
          gain.connect(context.destination);
          alertOscillatorsRef.current.add(oscillator);
          oscillator.onended = () => {
            alertOscillatorsRef.current.delete(oscillator);
            oscillator.disconnect();
            gain.disconnect();
          };
          oscillator.start(startAt);
          oscillator.stop(startAt + 0.25);
        });
      };
      setAlertPlaying(true);
      chime();
      alertIntervalRef.current = window.setInterval(chime, 1500);
    } catch {
      silenceRestAlert();
      setSoundMessage('Rest complete. Sound could not be played; the visual alert remains available.');
    }
  }

  async function enableSound() {
    const AudioContextConstructor = window.AudioContext;
    if (!AudioContextConstructor) {
      setSoundMessage('Audio is unavailable in this browser; the visual rest alert will still be shown.');
      return;
    }
    try {
      const context = audioContextRef.current?.state === 'closed'
        ? new AudioContextConstructor()
        : audioContextRef.current ?? new AudioContextConstructor();
      await context.resume();
      if (context.state !== 'running') {
        if (audioContextRef.current === context) audioContextRef.current = null;
        await context.close();
        setSoundEnabled(false);
        setSoundMessage('Audio is unavailable or suspended; the visual rest alert remains available.');
        return;
      }
      audioContextRef.current = context;
      setSoundEnabled(true);
      setSoundMessage('Rest timer sound is on.');
      if (restTimer.status === 'running' && Date.parse(restTimer.deadlineAt) > Date.now()) {
        alertableDeadlineRef.current = restTimer.deadlineAt;
        timerWasHiddenRef.current = false;
      }
    } catch {
      setSoundMessage('Audio could not be enabled; the visual rest alert remains available.');
    }
  }

  function disableSound() {
    setSoundEnabled(false);
    setSoundMessage('');
    silenceRestAlert();
  }

  function silenceRestAlert() {
    if (alertIntervalRef.current !== null) {
      window.clearInterval(alertIntervalRef.current);
      alertIntervalRef.current = null;
    }
    for (const oscillator of alertOscillatorsRef.current) {
      oscillator.onended = null;
      try { oscillator.stop(); } catch { /* The oscillator may already have ended. */ }
      oscillator.disconnect();
    }
    alertOscillatorsRef.current.clear();
    setAlertPlaying(false);
  }

  function chooseRestPreset(seconds: number) {
    setRestDurationDraft(seconds);
    setRestDurationSource('preset');
    setCustomRestMinutes(String(Math.floor(seconds / 60)));
    setCustomRestSeconds(String(seconds % 60));
  }

  function updateCustomRestDuration(minutes: string, seconds: string) {
    setCustomRestMinutes(minutes);
    setCustomRestSeconds(seconds);
    setRestDurationSource('custom');
    const parsedMinutes = Number(minutes);
    const parsedSeconds = Number(seconds);
    const total = parsedMinutes * 60 + parsedSeconds;
    setRestDurationDraft(
      minutes.trim() !== ''
        && seconds.trim() !== ''
        && Number.isInteger(parsedMinutes)
        && parsedMinutes >= 0
        && parsedMinutes <= 60
        && Number.isInteger(parsedSeconds)
        && parsedSeconds >= 0
        && parsedSeconds <= 59
        && total >= 1
        && total <= 3600
        ? total
        : null
    );
  }

  async function applyRestSettings() {
    if (restDurationDraft === null) {
      setError('Enter a rest duration from 0:01 to 60:00.');
      return;
    }

    const durationChanged = restDurationDraft !== restTimer.durationSeconds;
    const autoStartChanged = autoStartRestDraft !== (session.autoStartRest === true);
    const preferenceDuration = superset?.restDurationSeconds ?? exercise.restDurationSeconds;
    const customPreferenceChanged = restDurationSource === 'custom'
      && restDurationDraft !== preferenceDuration;
    let nextSession = session;
    if (durationChanged) {
      const changed = setStrengthSessionRestDuration(nextSession, restDurationDraft);
      if (!changed.valid) {
        setError(changed.error);
        return;
      }
      nextSession = changed.session;
    }
    if (autoStartChanged) {
      const changed = setStrengthSessionAutoStartRest(nextSession, autoStartRestDraft);
      if (!changed.valid) {
        setError(changed.error);
        return;
      }
      nextSession = changed.session;
    }

    if (customPreferenceChanged) {
      const preference = setStrengthGuidedSessionRestPreference(
        nextSession,
        exercise.id,
        restDurationDraft,
        superset?.id
      );
      if (!preference.valid) {
        setError(preference.error);
        return;
      }
      const result = onApplyCustomRestDuration(
        preference.session,
        restDurationDraft,
        exercise.id,
        superset?.id
      );
      if (!result.applied) {
        setError(result.message ?? 'The custom rest duration could not be saved.');
        return;
      }
      setError('');
      setTimerAnnouncement(result.message ?? '');
    } else if ((durationChanged || autoStartChanged) && !apply(nextSession)) {
      return;
    }

    if (soundDraftEnabled !== soundEnabled) {
      if (soundDraftEnabled) await enableSound();
      else disableSound();
    }
    setTimerOptionsOpen(false);
  }

  function afterRestTimerChange(next: StrengthGuidedSessionDraft) {
    const nextDeadline = next.restTimer?.status === 'running' ? next.restTimer.deadlineAt : null;
    const currentDeadline = session.restTimer?.status === 'running' ? session.restTimer.deadlineAt : null;
    if (currentDeadline && nextDeadline !== currentDeadline) {
      silenceRestAlert();
      alertableDeadlineRef.current = null;
      expiryHandledRef.current = null;
      setTimerAnnouncement('');
    }
    if (nextDeadline && nextDeadline !== currentDeadline) {
      silenceRestAlert();
      alertableDeadlineRef.current = nextDeadline;
      expiryHandledRef.current = null;
      timerWasHiddenRef.current = false;
      setTimerAnnouncement('');
    }
  }

  function updateInput(changes: Partial<SetInput>) {
    setInput(current => {
      const next = {
        ...current,
        ...changes,
        ...(Object.hasOwn(changes, 'load') ? { loadSource: 'user' as const } : {})
      };
      editedSetInputKeysRef.current.add(currentInputKey);
      setInputDraftsRef.current.set(currentInputKey, next);
      return next;
    });
  }

  function copyReferenceValues(values: SetInput, reference: 'previous-set' | 'last-workout') {
    updateInput(values);
    setCopyConfirmation(reference);
    if (copyConfirmationTimeoutRef.current !== null) {
      window.clearTimeout(copyConfirmationTimeoutRef.current);
    }
    copyConfirmationTimeoutRef.current = window.setTimeout(() => {
      setCopyConfirmation(null);
      copyConfirmationTimeoutRef.current = null;
    }, 1400);
  }

  function openTimerOptions() {
    const seconds = restTimer.durationSeconds;
    setCustomRestMinutes(String(Math.floor(seconds / 60)));
    setCustomRestSeconds(String(seconds % 60));
    setRestDurationDraft(seconds);
    setRestDurationSource([60, 90, 120, 150, 180].includes(seconds) ? 'preset' : 'custom');
    setAutoStartRestDraft(session.autoStartRest === true);
    setSoundDraftEnabled(soundEnabled);
    setError('');
    setTimerOptionsOpen(true);
  }

  function saveNotes() {
    const exerciseNotes = updateStrengthGuidedExerciseNotes(session, exercise.id, exerciseNotesDraft);
    if (!exerciseNotes.valid) {
      setError(exerciseNotes.error);
      return;
    }
    const workoutNotes = updateStrengthGuidedSession(exerciseNotes.session, { notes: workoutNotesDraft });
    if (!workoutNotes.valid) {
      setError(workoutNotes.error);
      return;
    }
    if (apply(workoutNotes.session)) setNotesOpen(false);
  }

  function startRestTimer() {
    const result = startStrengthSessionRestTimer(session, new Date().toISOString());
    if (!result.valid) setError(result.error);
    else {
      setTimerAnnouncement('');
      silenceRestAlert();
      apply(result.session);
    }
  }

  function activateRestTimer() {
    if (restTimer.status === 'running') {
      pauseRestTimer();
    } else if (restTimer.status === 'paused') {
      resumeRestTimer();
    } else if (restTimer.status === 'complete') {
      if (alertPlaying) {
        silenceRestAlert();
        setTimerAnnouncement('Rest complete. Alarm stopped.');
      }
    } else {
      startRestTimer();
    }
  }

  function pauseRestTimer() {
    const result = pauseStrengthSessionRestTimer(session, new Date().toISOString());
    if (!result.valid) setError(result.error);
    else {
      alertableDeadlineRef.current = null;
      apply(result.session);
    }
  }

  function resumeRestTimer() {
    const result = resumeStrengthSessionRestTimer(session, new Date().toISOString());
    if (!result.valid) setError(result.error);
    else apply(result.session);
  }

  function resetRestTimer() {
    const result = resetStrengthSessionRestTimer(session);
    if (!result.valid) {
      setError(result.error);
      return false;
    }
    else {
      alertableDeadlineRef.current = null;
      expiryHandledRef.current = null;
      setTimerAnnouncement('');
      silenceRestAlert();
      return apply(result.session);
    }
  }

  function moveToNextPending(next: StrengthGuidedSessionDraft) {
    const nextSet = selectNextStrengthSessionSet(next, exercise.id, set.id);
    if (!nextSet) return next;
    const nextIndex = next.exercises.findIndex(item => item.id === nextSet.exerciseId);
    const moved = moveStrengthSessionToSet(next, nextIndex, nextSet.setId);
    return moved.valid ? moved.session : next;
  }

  function confirmSet() {
    if (exercise.loadMeaning === undefined) {
      setError(LOAD_MEANING_ERROR);
      setExerciseMenuOpen(true);
      return;
    }
    const confirmedAt = new Date().toISOString();
    if (isTimedSet) {
      const providedSeconds = input.durationMinutes.trim() === '' && input.durationSeconds.trim() === ''
        ? null
        : Number(input.durationMinutes) * 60 + Number(input.durationSeconds);
      const elapsedSeconds = Math.floor(
        (timerMatchesCurrentSet
          ? selectStrengthExerciseTimerElapsedMilliseconds(exerciseTimer, confirmedAt) ?? 0
          : 0) / 1000
      );
      const actualDurationSeconds = providedSeconds ?? (elapsedSeconds > 0 ? elapsedSeconds : Number.NaN);
      if (!Number.isInteger(actualDurationSeconds) || actualDurationSeconds < 1 || actualDurationSeconds > 86_400) {
        setError('Enter an actual duration from 0:01 to 24:00:00, or run the exercise timer.');
        return;
      }
      const result = set.status === 'performed'
        ? correctStrengthSessionDuration(session, exercise.id, set.id, actualDurationSeconds)
        : confirmStrengthSessionDuration(session, exercise.id, set.id, actualDurationSeconds, confirmedAt);
      if (!result.valid) {
        setError(result.error);
        return;
      }
      apply(set.status === 'performed' ? result.session : moveToNextPending(result.session));
      return;
    }
    const reps = Number(input.reps);
    if (!Number.isInteger(reps) || reps < 1 || reps > 1000) {
      setError('Enter whole-number reps from 1 to 1,000.');
      return;
    }
    const load = readLoad(input, set.targetLoad, set.status === 'performed' ? set.actualLoad : undefined);
    if (load === null) {
      setError(INVALID_LOAD_ERROR);
      return;
    }
    const result = set.status === 'performed'
      ? correctStrengthSessionSet(session, exercise.id, set.id, reps, load ?? undefined)
      : confirmStrengthSessionSet(session, exercise.id, set.id, reps, confirmedAt, load ?? undefined);
    if (!result.valid) {
      setError(result.error);
      return;
    }
    apply(set.status === 'performed' ? result.session : moveToNextPending(result.session));
  }

  function startExerciseTiming() {
    const result = startStrengthExerciseTimer(session, new Date().toISOString());
    if (result.valid) apply(result.session);
    else setError(result.error);
  }

  function pauseExerciseTiming() {
    const result = pauseStrengthExerciseTimer(session, new Date().toISOString());
    if (result.valid) apply(result.session);
    else setError(result.error);
  }

  function resetExerciseTiming() {
    const result = resetStrengthExerciseTimer(session);
    if (result.valid) {
      updateInput({ durationMinutes: '', durationSeconds: '' });
      apply(result.session);
    } else setError(result.error);
  }

  function returnToTimedSet() {
    if (exerciseTimer.status === 'idle') return;
    const exerciseIndex = session.exercises.findIndex(item => item.id === exerciseTimer.exerciseId);
    const timedSet = session.exercises[exerciseIndex]?.sets.find(item => item.id === exerciseTimer.setId);
    if (exerciseIndex < 0 || !timedSet) return;
    selectSet(exerciseIndex, timedSet.id);
  }

  function skipSet() {
    const result = skipStrengthSessionSet(session, exercise.id, set.id);
    if (!result.valid) {
      setError(result.error);
      return;
    }
    apply(moveToNextPending(result.session));
  }

  function nextExercise() {
    if (session.currentExerciseIndex >= session.exercises.length - 1) return;
    const nextIndex = session.currentExerciseIndex + 1;
    const nextExercise = session.exercises[nextIndex]!;
    const target = nextExercise.sets.find(item => item.status === 'pending') ?? nextExercise.sets[0]!;
    const result = moveStrengthSessionToSet(session, nextIndex, target.id);
    if (result.valid) apply(result.session);
    else setError(result.error);
  }

  function selectWarmup() {
    const result = moveStrengthSessionToWarmup(session);
    if (result.valid) apply(result.session);
    else setError(result.error);
  }

  function addSet() {
    const last = exercise.sets.at(-1)!;
    const extra: StrengthPlannedSet = {
      id: `strength-session-set-${globalThis.crypto.randomUUID()}`,
      ...(last.measurement === undefined ? {} : { measurement: { ...last.measurement } }),
      ...(last.targetReps === undefined ? {} : { targetReps: last.targetReps }),
      ...(last.targetLoad === undefined ? {} : { targetLoad: { ...last.targetLoad } })
    };
    const result = addStrengthSessionSet(session, exercise.id, extra);
    if (result.valid) apply(result.session);
    else setError(result.error);
  }

  function adjustInput(field: 'load' | 'reps', direction: -1 | 1) {
    setInput(current => {
      const currentValue = Number(current[field]);
      const step = field === 'reps' ? 1 : 5;
      const minimum = field === 'reps' ? 1 : 0;
      const maximum = field === 'reps' ? 1000 : 10000;
      const value = Number.isFinite(currentValue) ? currentValue : minimum;
      const next = {
        ...current,
        [field]: String(Math.min(maximum, Math.max(minimum, value + direction * step))),
        ...(field === 'load' ? { loadSource: 'user' as const } : {})
      };
      editedSetInputKeysRef.current.add(currentInputKey);
      setInputDraftsRef.current.set(currentInputKey, next);
      return next;
    });
  }

  function updateDateTime(date: string, time: string) {
    try {
      const startedAt = localDateTimeInZone(date, time, session.timeZone).toISOString();
      const result = updateStrengthGuidedSession(session, { date, startedAt });
      if (result.valid) apply(result.session);
      else setError(result.error);
    } catch {
      setError('That local workout time is unavailable in this time zone.');
    }
  }

  function finish() {
    if (finishingRef.current) return;
    if (!hasPerformedStrengthSessionSet(session)) {
      setError('Confirm at least one set before saving completed activity.');
      return;
    }
    const eligibleOptions = rhythmOptions.filter(option => option.eligible);
    const selectedOption = session.rhythmId
      ? rhythmOptions.find(item => item.rhythm.id === session.rhythmId)
      : undefined;
    const selectingWorkoutOnly = eligibleOptions.length === 0 || workoutOnlySelected;
    let sessionToFinish = session;
    if (!selectingWorkoutOnly && !selectedOption?.eligible) {
      setError(selectedOption?.reason ?? 'Choose a Rhythm or select Workout only before saving.');
      workoutRhythmSelectionRef.current?.focus({ preventScroll: true });
      return;
    }
    if (selectingWorkoutOnly && session.rhythmId) {
      const detached = updateStrengthGuidedSessionRhythm(session, undefined);
      if (!detached.valid) {
        setError(detached.error);
        return;
      }
      const draftSaveError = onChange(detached.session);
      if (draftSaveError) {
        setError(draftSaveError);
        return;
      }
      sessionToFinish = detached.session;
    }
    finishingRef.current = true;
    const result = finishStrengthGuidedSession(
      sessionToFinish,
      `guided-workout-${sessionToFinish.id}`,
      new Date().toISOString()
    );
    if (!result.valid) {
      setError(result.error);
      finishingRef.current = false;
      return;
    }
    const saveError = onFinish(result.log);
    if (saveError) {
      setError(saveError);
      finishingRef.current = false;
    }
  }

  function selectSet(exerciseIndex: number, setId: string) {
    setInputDraftsRef.current.set(currentInputKey, input);
    const result = moveStrengthSessionToSet(session, exerciseIndex, setId);
    if (result.valid) {
      let nextSession = result.session;
      if (exerciseIndex !== session.currentExerciseIndex && restTimer.status === 'idle') {
        const selectedExercise = nextSession.exercises[exerciseIndex]!;
        const selectedSuperset = nextSession.supersetGroups?.find(group => group.exerciseIds.includes(selectedExercise.id));
        const durationSeconds = selectedSuperset?.restDurationSeconds ?? selectedExercise.restDurationSeconds;
        const changedRest = setStrengthSessionRestDuration(nextSession, durationSeconds);
        if (changedRest.valid) nextSession = changedRest.session;
      }
      setError('');
      const selectedExercise = nextSession.exercises[exerciseIndex]!;
      const selectedSet = selectedExercise.sets.find(item => item.id === setId)!;
      const selectedKey = sessionInputKey(selectedExercise.id, selectedSet.id);
      const selectedPrevious = selectPreviousStrengthSetValues(
        workouts, nextSession, selectedExercise.id, selectedExercise.sets.indexOf(selectedSet)
      );
      const selectedSetIndex = selectedExercise.sets.indexOf(selectedSet);
      const selectedWorkoutLoad = previousPerformedLoad(selectedPrevious, selectedExercise.id, selectedSetIndex);
      const selectedCurrentWorkoutLoad = latestPerformedLoad(
        nextSession, selectedExercise.id, selectedExercise.loadMeaning, preferredWeightUnit
      );
      setInput(setInputDraftsRef.current.get(selectedKey)
        ?? createInput(
          selectedSet,
          selectedPrevious,
          preferredWeightUnit,
          selectedExercise.loadMeaning,
          selectedWorkoutLoad,
          selectedCurrentWorkoutLoad,
          latestPerformedSet(nextSession, selectedExercise.id),
          isOrdinaryWorkingSet(selectedSet, selectedSet.measurement?.kind === 'duration')
        ));
      apply(nextSession);
    } else setError(result.error);
  }

  const currentLoad = set.status === 'performed' ? set.actualLoad : set.targetLoad;
  const exerciseExternalLoad = exercise.sets
    .map(item => item.targetLoad)
    .find((load): load is Extract<StrengthLoad, { kind: 'external' }> => load?.kind === 'external');
  const targetLoadMeaning = exercise.loadMeaning
    ?? exerciseExternalLoad?.meaning
    ?? (set.targetLoad?.kind === 'bodyweight' ? 'bodyweight'
      : set.targetLoad?.kind === 'external' ? set.targetLoad.meaning : undefined);
  const loadInputLabel = isStrengthAddedLoadExercise(exercise) ? 'Added weight'
    : targetLoadMeaning === 'per-dumbbell' ? 'Per dumbbell'
      : targetLoadMeaning === 'per-side' ? 'Per side' : 'Weight';
  const previousWorkout = previous?.workout;
  const previousWorkoutExercise = previousWorkout?.exercises?.find(item => item.id === exercise.id);
  const previousWorkoutSet = previousWorkoutExercise?.sets[setIndex];
  const previousPerformance = previousWorkoutSet?.status === 'performed'
    ? formatReferencePerformance(previousWorkoutSet, preferredWeightUnit)
    : null;
  const lastSetInput = lastSet?.exercise.id === exercise.id
    ? referenceInputChanges(
      lastSet.set,
      lastSet.exercise.equipment,
      exercise.equipment,
      targetLoadMeaning,
      preferredWeightUnit
    )
    : null;
  const previousSetInput = previousWorkoutSet?.status === 'performed' && previousWorkoutExercise
    ? referenceInputChanges(
      previousWorkoutSet,
      previousWorkoutExercise.equipment,
      exercise.equipment,
      targetLoadMeaning,
      preferredWeightUnit
    )
    : null;
  const superset = session.supersetGroups?.find(group => group.exerciseIds.includes(exercise.id));
  const supersetPartner = superset
    ? session.exercises.find(item => item.id === superset.exerciseIds.find(id => id !== exercise.id))
    : undefined;
  const supersetRoundCount = superset
    ? Math.max(...superset.exerciseIds.map(id => session.exercises.find(item => item.id === id)?.sets.length ?? 0))
    : 0;
  const nextExecution = selectNextStrengthSessionSet(session, exercise.id, set.id);
  const nextExecutionExercise = nextExecution
    ? session.exercises.find(item => item.id === nextExecution.exerciseId)
    : undefined;
  const exerciseElapsedSeconds = Math.floor(exerciseElapsedMilliseconds / 1000);
  const hasPendingSets = session.exercises.some(item => item.sets.some(itemSet => itemSet.status === 'pending'));
  const performedSetChanged = set.status === 'performed' && (isTimedSet
    ? Number(input.durationMinutes || 0) * 60 + Number(input.durationSeconds || 0) !== (set.actualDurationSeconds ?? 0)
    : Number(input.reps) !== (set.actualReps ?? 0)
      || !loadsEqual(readLoad(input, set.targetLoad, set.actualLoad), set.actualLoad));
  const canFinishFromEntry = set.status === 'performed' && !performedSetChanged && !hasPendingSets;
  const timedTargetReached = isTimedSet && exerciseElapsedMilliseconds >= targetDurationSeconds * 1000;
  const restTimerAction = restTimer.status === 'running'
    ? 'Pause rest timer'
    : restTimer.status === 'paused'
      ? 'Resume rest timer'
      : restTimer.status === 'complete' && alertPlaying
        ? 'Stop rest alarm'
        : 'Start rest timer';
  const finishReview = () => {
    setWorkoutOnlySelected(
      !session.rhythmId || !rhythmOptions.some(option => option.eligible)
    );
    setReviewing(true);
    setError('');
  };

  return (
    <>
      <MoneyGoalDialog
        title={reviewing ? 'Finish & review' : session.workoutName}
        intro={reviewing ? 'Review completed, skipped, and unfinished sets before saving.' : 'Guided workout'}
        labelledBy="strength-guided-session-title"
        titleId="strength-guided-session-title"
        {...(reviewing ? {
          titleLeadingAction: (
            <span className="strength-guided__review-check" aria-hidden="true">
              <svg viewBox="0 0 24 24" focusable="false">
                <path d="m7 12 3 3 7-7" />
              </svg>
            </span>
          )
        } : {})}
        {...(reviewing ? { closeLabel: 'Pause and close workout' } : {})}
        {...(!reviewing ? {
          titleTrailingAction: (
            <button
              ref={exerciseMenuButtonRef}
              type="button"
              className="strength-guided__header-menu-trigger"
              aria-haspopup="menu"
              aria-expanded={exerciseMenuOpen}
              onClick={() => setExerciseMenuOpen(true)}
            >
              {sequenceIndex + 1} of {sequenceLength}
              <span aria-hidden="true">⌄</span>
            </button>
          )
        } : {})}
        bodyClassName="strength-dialog-body strength-guided"
        dialogClassName={`strength-guided-dialog ${reviewing ? 'strength-guided-dialog--reviewing' : 'strength-guided-dialog--active'}`}
        phoneFullScreen
        scrollableBody={!reviewing}
        scrollHeaderWithBody={!reviewing}
        onClose={onClose}
      >
      {reviewing ? (
        <div className="strength-guided__review">
          <h3 id="guided-review-summary" className="visually-hidden">Session summary</h3>
          <div className="strength-guided__review-summary">
            <p>
              {session.exercises.length} {session.exercises.length === 1 ? 'exercise' : 'exercises'}
              {' · '}
              {performedSetCount(session)} {performedSetCount(session) === 1 ? 'set' : 'sets'} completed
              {countStatus(session, 'pending') > 0 && (
                <> · {countStatus(session, 'pending')} {countStatus(session, 'pending') === 1 ? 'unfinished set' : 'unfinished sets'}</>
              )}
              {countStatus(session, 'skipped') > 0 && (
                <> · {countStatus(session, 'skipped')} {countStatus(session, 'skipped') === 1 ? 'skipped set' : 'skipped sets'}</>
              )}
            </p>
            <div
              className="strength-guided__summary-grid visually-hidden"
              role="group"
              aria-label="Workout summary"
              aria-describedby="guided-review-summary-description"
            >
              <p id="guided-review-summary-description" className="visually-hidden">
                Sets counts include performed sets only; unfinished and skipped sets are counted separately.
              </p>
              <SummaryMetric count={session.exercises.length} singular="exercise" plural="exercises" />
              <SummaryMetric count={performedSetCount(session)} singular="set" plural="sets" />
              <SummaryMetric
                count={countStatus(session, 'pending')}
                singular="set unfinished"
                plural="sets unfinished"
              />
              <SummaryMetric
                count={countStatus(session, 'skipped')}
                singular="set skipped"
                plural="sets skipped"
              />
            </div>
          </div>
          <button
            type="button"
            className="strength-guided__review-date-row"
            aria-expanded={reviewDateEditorOpen}
            aria-controls="strength-guided-review-date-editor"
            onClick={() => setReviewDateEditorOpen(open => !open)}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
              <rect x="3.5" y="5" width="17" height="16" rx="2" />
              <path d="M7.5 3v4M16.5 3v4M3.5 9h17M8 14l2.5 2.5L16 12" />
            </svg>
            <span>{formatReviewDateTime(session)}</span>
            <svg className="strength-guided__review-date-edit" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
              <path d="m4 16.5-.8 4.3 4.3-.8L19.8 7.7a2.2 2.2 0 0 0-3.1-3.1L4 16.5Z" />
              <path d="m14.9 6.4 3.1 3.1" />
            </svg>
            <span className="visually-hidden">Edit workout date and time</span>
          </button>
          {reviewDateEditorOpen && (
            <div
              id="strength-guided-review-date-editor"
              className="strength-guided__metadata strength-guided__review-metadata"
            >
              <label className="strength-form-field">Workout date
                <input type="date" value={session.date} onChange={event => updateDateTime(event.currentTarget.value, timeFields.time)} />
              </label>
              <label className="strength-form-field">Start time
                <input type="time" value={timeFields.time} onChange={event => updateDateTime(session.date, event.currentTarget.value)} />
              </label>
            </div>
          )}
          {(session.sharedWith.length > 0 || session.notes) && (
            <section aria-label="Workout details">
            {session.sharedWith.length > 0 && (
              <div className="strength-guided__participants" role="group" aria-label="Workout participants">
                <span>Participants:</span>
                {session.sharedWith.map(id => {
                    const person = people.find(item => item.id === id);
                    return person ? <PersonBadge key={id} person={person} presentation="static" /> : null;
                  })}
              </div>
            )}
            {session.notes && <p>Workout notes: {session.notes}</p>}
            </section>
          )}
          <div className="strength-exercise-results-list">
            {session.exercises.map(item => {
              const group = session.supersetGroups?.find(candidate => candidate.exerciseIds.includes(item.id));
              const memberIndex = group?.exerciseIds.indexOf(item.id) ?? -1;
              const partner = group && memberIndex >= 0
                ? session.exercises.find(exercise => exercise.id === group.exerciseIds[1 - memberIndex])
                : undefined;
              return (
                <StrengthExerciseResults
                  key={item.id}
                  exercise={item}
                  workouts={workouts}
                  reference={session}
                  preferredWeightUnit={preferredWeightUnit}
                  presentation="review"
                  {...(group ? {
                    supersetContext: `Superset with ${partner?.name ?? 'exercise unavailable'} · Pair rest ${formatDuration(group.restDurationSeconds)}`
                  } : {})}
                />
              );
            })}
          </div>
          <StrengthRhythmCompletionPicker
            presentation="guided"
            fieldsetRef={workoutRhythmSelectionRef}
            options={rhythmOptions}
            {...(session.rhythmId ? { selectedRhythmId: session.rhythmId } : {})}
            workoutOnlySelected={workoutOnlySelected}
            onWorkoutOnlyChange={chooseWorkoutOnly}
            onSelect={selectWorkoutRhythm}
          />
          {error && <p className="strength-form-error" role="alert">{error}</p>}
          <div className="money-goal-dialog__actions">
            <button type="button" className="btn mini ghost" onClick={() => { setReviewing(false); setError(''); }}>Return to workout</button>
            <button type="button" className="btn mini" disabled={!hasPerformedStrengthSessionSet(session)} onClick={() => finish()}>Finish & save</button>
          </div>
        </div>
      ) : (
        <div className="strength-guided__content">
          <section className="strength-guided__exercise" aria-labelledby="strength-guided-exercise-heading">
            <div className="strength-guided__exercise-heading">
              <div className="strength-guided__exercise-copy">
                <div className="strength-guided__exercise-title-row">
                <h3 id="strength-guided-exercise-heading">{isWarmup ? 'Warmup' : exercise.name}</h3>
                {!isWarmup && (
                  <HealthScoreInfoButton
                    ref={exerciseDetailsButtonRef}
                    label="Exercise details"
                    expanded={exerciseDetailsOpen}
                    controls={exerciseDetailsDialogId}
                    onClick={() => setExerciseDetailsOpen(true)}
                    className="strength-guided__exercise-details-trigger"
                  />
                )}
                {!isWarmup && superset && (
                  <details className="strength-guided__superset-info">
                    <summary aria-label="Superset" title="Superset">SS</summary>
                    <span>
                      Round {setIndex + 1} of {supersetRoundCount}
                      {nextExecutionExercise && ` · Next: ${nextExecutionExercise.name}`}
                    </span>
                  </details>
                )}
                </div>
                {!isWarmup && exercise.notes && (
                  <p className="strength-guided__exercise-note">{exercise.notes}</p>
                )}
              </div>
            </div>
            {exerciseMenuOpen && (
              <AnchoredPopover
                anchorRef={exerciseMenuButtonRef}
                label="Workout navigation"
                role="menu"
                className="strength-guided__exercise-menu"
                onClose={() => setExerciseMenuOpen(false)}
              >
                {session.includeWarmup === true && (
                  <button
                    type="button"
                    role="menuitem"
                    aria-current={isWarmup ? 'true' : undefined}
                    onClick={() => {
                      selectWarmup();
                      setExerciseMenuOpen(false);
                    }}
                  >
                    <span>Warmup · {warmupDurationMinutes} min</span>
                    {isWarmup && <span aria-hidden="true">✓</span>}
                  </button>
                )}
                {session.exercises.map((item, index) => (
                  <button
                    key={item.id}
                    type="button"
                    role="menuitem"
                    aria-current={!isWarmup && index === session.currentExerciseIndex ? 'true' : undefined}
                    onClick={() => {
                      const target = item.sets.find(candidate => candidate.status === 'pending') ?? item.sets[0]!;
                      selectSet(index, target.id);
                      setExerciseMenuOpen(false);
                    }}
                  >
                    <span>{item.name}</span>
                    {!isWarmup && index === session.currentExerciseIndex && <span aria-hidden="true">✓</span>}
                  </button>
                ))}
                <div className="strength-guided__exercise-menu-separator" role="separator" />
                <button type="button" role="menuitem" onClick={() => {
                  setExerciseMenuOpen(false);
                  finishReview();
                }}>Finish &amp; review</button>
                <button type="button" role="menuitem" onClick={() => {
                  setExerciseMenuOpen(false);
                  setConfirmingDiscard(true);
                }} className="strength-guided__exercise-menu-destructive">Discard workout</button>
                {!isWarmup && <button type="button" role="menuitem" onClick={() => {
                  setExerciseMenuOpen(false);
                  if (exerciseMenuButtonRef.current) onEditExerciseDetails(exercise.id, exerciseMenuButtonRef.current);
                }}>Edit exercise details</button>}
                <button type="button" role="menuitem" onClick={() => {
                  setExerciseMenuOpen(false);
                  onClose();
                }}>Close</button>
              </AnchoredPopover>
            )}
            {isWarmup ? (
              <section className="strength-guided__exercise-timer" aria-label="Warmup timer">
                <p>
                  Warmup · {warmupDurationMinutes} {warmupDurationMinutes === 1 ? 'minute' : 'minutes'} ·{' '}
                  <span role="status" aria-live="polite">
                    {warmupTimer.status === 'idle' ? 'Not started'
                      : warmupTimer.status === 'running' ? 'In progress'
                        : warmupTimer.status === 'paused' ? 'Paused'
                          : warmupTimer.status === 'complete' ? 'Complete' : 'Skipped'}
                  </span>
                </p>
                <strong role="timer" aria-label="Warmup countdown">
                  {formatRestClock(warmupRemainingMilliseconds)}
                </strong>
                <div className="strength-guided__timer-actions">
                  {warmupTimer.status === 'idle' ? (
                    <button type="button" className="btn mini" onClick={startWarmup}>Start warmup</button>
                  ) : warmupTimer.status === 'running' || warmupTimer.status === 'paused' ? (
                    <>
                      <button type="button" className="btn mini" onClick={pauseOrResumeWarmup}>
                        {warmupTimer.status === 'paused' ? 'Resume warmup' : 'Pause warmup'}
                      </button>
                      <button type="button" className="btn mini ghost" onClick={finishWarmup}>Finish warmup</button>
                    </>
                  ) : null}
                  {(warmupTimer.status === 'idle' || warmupTimer.status === 'running' || warmupTimer.status === 'paused')
                    && <button type="button" className="btn mini ghost" onClick={skipWarmup}>Skip warmup</button>}
                </div>
              </section>
            ) : (
              <>
                <div className="strength-guided__set-strip" role="group" aria-label={`${exercise.name} set progress`}>
                  {exercise.sets.map((item, index) => (
                    <Fragment key={item.id}>
                      {index > 0 && <span className="strength-guided__set-connector" aria-hidden="true" />}
                      <button
                        type="button"
                        className={`strength-guided__set strength-guided__set--${item.status}`}
                        aria-label={`Set ${index + 1}${item.label ? `, ${item.label}` : ''}, ${item.status}${item.status === 'performed' ? `, ${formatSet(item, preferredWeightUnit)}` : ''}`}
                        aria-current={item.id === session.currentSetId ? 'step' : undefined}
                        onClick={() => selectSet(session.currentExerciseIndex, item.id)}
                      >
                        <span aria-hidden="true">
                          {item.status === 'performed' ? '✓' : item.status === 'skipped' ? '×' : index + 1}
                        </span>
                      </button>
                    </Fragment>
                  ))}
                  <span className="strength-guided__set-connector" aria-hidden="true" />
                  <button
                    type="button"
                    className="strength-guided__set strength-guided__set--add"
                    aria-label="Add set"
                    onClick={addSet}
                  >
                    <span aria-hidden="true">+</span>
                  </button>
                </div>
                {set.label && (
                  <p className="strength-guided__side-indicator" aria-live="polite">{set.label}</p>
                )}
              </>
            )}
          </section>
          {exerciseDetailsOpen && !isWarmup && (
            <MoneyGoalDialog
              dialogId={exerciseDetailsDialogId}
              title="Exercise details"
              labelledBy={exerciseDetailsTitleId}
              titleId={exerciseDetailsTitleId}
              initialFocusId={exerciseDetailsTitleId}
              closeLabel="Close Exercise details"
              closeOnEscape
              stopEscapePropagation
              dismissOnBackdrop
              portalToBody
              dialogClassName="strength-guided__exercise-details-dialog"
              bodyClassName="strength-guided__exercise-details-content"
              onClose={() => setExerciseDetailsOpen(false)}
            >
              <dl className="strength-guided__exercise-details-list">
                <div>
                  <dt>Equipment</dt>
                  <dd>{exercise.equipment || 'Not specified'}</dd>
                </div>
                <div>
                  <dt>Weight basis</dt>
                  <dd>{targetLoadMeaning === 'bodyweight'
                    ? 'Bodyweight'
                    : targetLoadMeaning ? loadMeaningName(targetLoadMeaning) : 'Not set'}</dd>
                </div>
                <div>
                  <dt>Units</dt>
                  <dd>{targetLoadMeaning === 'bodyweight' ? 'Not applicable' : input.unit}</dd>
                </div>
                {superset && (
                  <>
                    <div>
                      <dt>Superset partner</dt>
                      <dd>{supersetPartner?.name ?? 'Exercise unavailable'}</dd>
                    </div>
                    <div>
                      <dt>Pair rest</dt>
                      <dd>{formatDuration(superset.restDurationSeconds)}</dd>
                    </div>
                  </>
                )}
              </dl>
            </MoneyGoalDialog>
          )}
          {!isWarmup && <section className="strength-rest-timer" aria-label="Rest timer">
            <div className={`strength-rest-timer__clock-wrap${restTimer.status === 'complete' && alertPlaying ? ' strength-rest-timer__clock-wrap--silence' : ''}`}>
              <button
                type="button"
                className="strength-rest-timer__clock-action"
                aria-label={restTimerAction}
                disabled={restTimer.status === 'idle' && restTimer.durationSeconds === 0}
                onClick={activateRestTimer}
              >
                <span className="strength-rest-timer__clock" role="timer" aria-label="Rest countdown">
                  {formatRestClock(remainingMilliseconds)}
                </span>
                <span className="strength-rest-timer__clock-status">
                  {restTimer.status === 'complete'
                    ? alertPlaying ? 'Tap to stop' : 'Rest complete'
                    : restTimer.status === 'running'
                      ? 'Resting · Tap to pause'
                      : restTimer.status === 'paused'
                        ? 'Paused · Tap to resume'
                        : restTimer.durationSeconds > 0
                          ? 'Tap to start'
                          : 'Choose a duration'}
                </span>
              </button>
              <button
                ref={timerOptionsButtonRef}
                type="button"
                className="strength-rest-timer__options-trigger"
                aria-label="Rest timer settings"
                aria-haspopup="dialog"
                aria-expanded={timerOptionsOpen}
                onClick={openTimerOptions}
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
                  strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
                  <path d="M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7Z" />
                  <path d="m19.4 15 .1.1a1.8 1.8 0 1 1-2.5 2.5l-.1-.1a1.8 1.8 0 0 0-3 .8v.2a1.8 1.8 0 1 1-3.6 0v-.2a1.8 1.8 0 0 0-3-.8l-.1.1a1.8 1.8 0 1 1-2.5-2.5l.1-.1a1.8 1.8 0 0 0-.8-3H4a1.8 1.8 0 1 1 0-3.6h.2a1.8 1.8 0 0 0 .8-3l-.1-.1a1.8 1.8 0 1 1 2.5-2.5l.1.1a1.8 1.8 0 0 0 3-.8V2a1.8 1.8 0 1 1 3.6 0v.2a1.8 1.8 0 0 0 3 .8l.1-.1a1.8 1.8 0 1 1 2.5 2.5l-.1.1a1.8 1.8 0 0 0 .8 3h.2a1.8 1.8 0 1 1 0 3.6H20a1.8 1.8 0 0 0-.6 2.9Z" />
                </svg>
              </button>
            </div>
            <p className="visually-hidden" role="status" aria-live="polite" aria-atomic="true">
              {[timerAnnouncement, soundMessage].filter(Boolean).join(' ')}
            </p>
          </section>}
          {!isWarmup && timerOptionsOpen && (
            <MoneyGoalDialog
              title="Rest settings"
              labelledBy="strength-rest-settings-title"
              titleId="strength-rest-settings-title"
              initialFocusId="strength-rest-settings-title"
              closeLabel="Close Rest settings"
              closeOnEscape
              stopEscapePropagation
              dismissOnBackdrop
              portalToBody
              anchorRef={timerOptionsButtonRef}
              dialogClassName="money-goal-dialog--strength-rest-settings"
              bodyClassName="strength-rest-settings__content"
              onClose={() => setTimerOptionsOpen(false)}
            >
              <div className="strength-rest-duration-picker__presets" role="group" aria-label="Rest duration presets">
                {[60, 90, 120, 150, 180].map(seconds => (
                  <button
                    type="button"
                    key={seconds}
                    className="btn mini ghost"
                    aria-pressed={restDurationDraft === seconds}
                    onClick={() => chooseRestPreset(seconds)}
                  >
                    {formatRestPreset(seconds)}
                  </button>
                ))}
              </div>
              <section className="strength-rest-duration-picker__custom" aria-labelledby="strength-custom-rest-heading">
                <h3 id="strength-custom-rest-heading">Custom duration</h3>
                <div className="strength-rest-duration-picker__custom-fields">
                  <label className="strength-form-field">Minutes
                    <input
                      type="number"
                      inputMode="numeric"
                      min="0"
                      max="60"
                      step="1"
                      value={customRestMinutes}
                      onChange={event => updateCustomRestDuration(
                        event.currentTarget.value, customRestSeconds
                      )}
                    />
                  </label>
                  <label className="strength-form-field">Seconds
                    <input
                      type="number"
                      inputMode="numeric"
                      min="0"
                      max="59"
                      step="1"
                      value={customRestSeconds}
                      onChange={event => updateCustomRestDuration(
                        customRestMinutes, event.currentTarget.value
                      )}
                    />
                  </label>
                </div>
              </section>
              <label className="strength-rest-timer__option">
                <input
                  type="checkbox"
                  checked={soundDraftEnabled}
                  onChange={event => setSoundDraftEnabled(event.currentTarget.checked)}
                />
                Sound
              </label>
              <label className="strength-rest-timer__option">
                <input
                  type="checkbox"
                  checked={autoStartRestDraft}
                  onChange={event => setAutoStartRestDraft(event.currentTarget.checked)}
                />
                Auto-start rest
              </label>
              <button
                type="button"
                className="strength-guided__reset-timer strength-rest-settings__reset"
                onClick={() => {
                  if (resetRestTimer()) setTimerOptionsOpen(false);
                }}
              >
                Reset rest timer
              </button>
              {error && <p className="strength-form-error" role="alert">{error}</p>}
              <div className="strength-rest-settings__actions">
                <button
                  type="button"
                  className="btn mini strength-rest-settings__apply"
                  disabled={restDurationDraft === null}
                  onClick={() => void applyRestSettings()}
                >
                  Apply
                </button>
              </div>
            </MoneyGoalDialog>
          )}
          {!isWarmup && <section className="strength-guided__entry"
            aria-label={`Set ${setIndex + 1}${set.label ? `, ${set.label}` : ''} entry`}>
            <div className="strength-guided__performance-references">
              <PerformanceReference
                {...(lastSetInput && lastSet ? {
                  accessibleName: `Copy values from this workout's last set, ${lastSet.exercise.name}, to the current set`,
                  onCopy: () => copyReferenceValues(lastSetInput, 'previous-set')
                } : {})}
              >
                <span>Previous set</span>
                {lastSet?.exercise.id !== exercise.id && lastSet && (
                  <span className="strength-guided__performance-context">
                    {lastSet.exercise.name} · {formatReferenceExerciseContext(
                      lastSet.exercise, lastSet.set, preferredWeightUnit
                    )}
                  </span>
                )}
                <strong className={lastSet ? undefined : 'strength-guided__previous-value--empty'}>
                  {lastSet ? formatReferencePerformance(lastSet.set, preferredWeightUnit) : 'No previous set'}
                </strong>
                {copyConfirmation === 'previous-set' && (
                  <span className="strength-guided__copy-confirmation" role="status">Copied</span>
                )}
              </PerformanceReference>
              <PerformanceReference
                {...(previousSetInput ? {
                  accessibleName: `Copy values from last workout, set ${setIndex + 1} for ${exercise.name}, to the current set`,
                  onCopy: () => copyReferenceValues(previousSetInput, 'last-workout')
                } : {})}
              >
                <div className="strength-guided__previous-meta">
                  <span>Last workout · Set {setIndex + 1}</span>
                </div>
                <strong className={previousPerformance ? undefined : 'strength-guided__previous-value--empty'}>
                  {previousPerformance ?? 'No previous performance'}
                </strong>
                {copyConfirmation === 'last-workout' && (
                  <span className="strength-guided__copy-confirmation" role="status">Copied</span>
                )}
              </PerformanceReference>
            </div>
            {previous?.loadMeaningMismatch && (
              <p className="strength-guided__notice">Previous load meaning differs; not copied.</p>
            )}
            {set.status === 'skipped' && <p className="strength-guided__notice">This set was skipped. It will remain skipped in the workout record.</p>}
            {set.status !== 'skipped' && (
              isTimedSet ? (
                <section className="strength-guided__exercise-timer" aria-label="Timed exercise">
                  <p>Target · {isPerSideSet
                    ? `${formatDuration(Math.floor(targetDurationSeconds / 2))} per side · ${formatDuration(targetDurationSeconds)} total`
                    : formatDuration(targetDurationSeconds)}</p>
                  <strong role="timer" aria-label="Exercise elapsed time">{formatDuration(exerciseElapsedSeconds)}</strong>
                  <p>{!timerMatchesCurrentSet
                    ? `Timer continues for ${timerExercise?.name ?? 'another exercise'}${timerSetIndex >= 0 ? ` · Set ${timerSetIndex + 1}` : ''}.`
                    : timedTargetReached
                      ? 'Target reached · Log set when ready.'
                      : 'Exercise time · separate from rest'}</p>
                  <div className="strength-guided__timer-actions">
                    {exerciseTimer.status === 'running'
                      ? <button type="button" className="btn mini ghost" onClick={pauseExerciseTiming}>Pause</button>
                      : exerciseTimer.status === 'paused' && !timerMatchesCurrentSet
                        ? <button type="button" className="btn mini ghost" onClick={returnToTimedSet}>Return to timed set</button>
                        : <button type="button" className="btn mini ghost" onClick={startExerciseTiming}>
                          {exerciseTimer.status === 'paused' ? 'Resume' : 'Start'}
                        </button>}
                    <button type="button" className="btn mini ghost" onClick={resetExerciseTiming}>Reset</button>
                  </div>
                  <div className="strength-guided__duration-entry">
                    <label className="strength-form-field">Actual minutes
                      <input type="number" min="0" max="1440" step="1" inputMode="numeric"
                        value={input.durationMinutes}
                        onChange={event => {
                          const durationMinutes = event.currentTarget.value;
                          updateInput({ durationMinutes });
                        }} />
                    </label>
                    <label className="strength-form-field">Actual seconds
                      <input type="number" min="0" max="59" step="1" inputMode="numeric"
                        value={input.durationSeconds}
                        onChange={event => {
                          const durationSeconds = event.currentTarget.value;
                          updateInput({ durationSeconds });
                        }} />
                    </label>
                  </div>
                  <p className="strength-guided__timer-note">The target never confirms a set automatically. Logging records the actual duration.</p>
                </section>
              ) : (
                <>
                  <div className="strength-guided__inputs" role="group" aria-label="Current set values">
                    {exercise.loadMeaning === 'bodyweight' || currentLoad?.kind === 'bodyweight' || input.meaning === 'bodyweight' ? (
                      <div className="strength-guided__input-module strength-guided__input-module--bodyweight" role="group" aria-label="Bodyweight load">
                        <span className="strength-guided__input-label">Load</span>
                        <strong>Bodyweight</strong>
                      </div>
                    ) : (
                      <NumericControl
                        id="strength-guided-weight"
                        label={`${loadInputLabel} (${input.unit})`}
                        groupLabel={`${loadInputLabel} in ${input.unit}`}
                        value={input.load}
                        min={0}
                        max={10000}
                        step="any"
                        placeholder="—"
                        className="strength-guided__input-module"
                        {...(set.status === 'pending' && input.loadSource === 'carried'
                          ? { inputClassName: 'strength-guided__weight-input--carried' }
                          : {})}
                        stepperClassName="strength-guided__steppers"
                        decreaseLabel={`Decrease weight by 5 ${input.unit}`}
                        increaseLabel={`Increase weight by 5 ${input.unit}`}
                        onChange={load => updateInput({ load })}
                        onStep={direction => adjustInput('load', direction)}
                      />
                    )}
                    <NumericControl
                      id="strength-guided-reps"
                      label={isPerSideSet ? 'Reps per side' : 'Reps'}
                      value={input.reps}
                      min={1}
                      max={1000}
                      step={1}
                      inputMode="numeric"
                      required
                      className="strength-guided__input-module"
                      stepperClassName="strength-guided__steppers"
                      decreaseLabel="Decrease reps by 1"
                      increaseLabel="Increase reps by 1"
                      groupLabel={isPerSideSet ? 'Repetitions per side' : 'Repetitions'}
                      onChange={reps => updateInput({ reps })}
                      onStep={direction => adjustInput('reps', direction)}
                    />
                  </div>
                </>
              )
            )}
            {error && !timerOptionsOpen && <p className="strength-form-error" role="alert">{error}</p>}
            <div className={`strength-guided__actions${canFinishFromEntry ? ' strength-guided__actions--finish-ready' : ''}`}>
              {set.status === 'pending' && (
                <button type="button" className="btn mini strength-guided__confirm" onClick={confirmSet}>
                  {`Log set ${setIndex + 1}`}
                </button>
              )}
              {set.status === 'performed' && performedSetChanged && (
                <button type="button" className="btn mini strength-guided__confirm" onClick={confirmSet}>
                  Save changes
                </button>
              )}
              {canFinishFromEntry && (
                <button type="button" className="btn mini strength-guided__confirm strength-guided__confirm--finish"
                  onClick={finishReview}>
                  Finish &amp; review
                </button>
              )}
              <div className="strength-guided__secondary-actions">
                {set.status === 'pending' && <button type="button" className="btn mini ghost" onClick={skipSet}>Skip set</button>}
                {session.currentExerciseIndex < session.exercises.length - 1 && (
                  <div>
                    <button type="button" className="btn mini ghost" onClick={nextExercise}>Next exercise</button>
                  </div>
                )}
              </div>
              {session.currentExerciseIndex < session.exercises.length - 1 && (
                <p className="strength-guided__up-next">
                  Up next · {session.exercises[session.currentExerciseIndex + 1]!.name}
                </p>
              )}
            </div>
          </section>}
          <div className="strength-guided__footer">
            <div className="strength-guided__footer-actions">
              <button ref={notesButtonRef} type="button" className="btn mini ghost strength-guided__notes-button"
                onClick={() => setNotesOpen(true)}>Notes</button>
            </div>
          </div>
          {confirmingDiscard && (
            <section className="strength-guided__discard" role="alertdialog" aria-labelledby="strength-guided-discard-title">
              <h3 id="strength-guided-discard-title">Discard this workout?</h3>
              <p>Only the in-progress draft will be removed. No completed activity has been saved.</p>
              <div className="money-goal-dialog__actions">
                <button type="button" className="btn mini danger" onClick={() => {
                  const discardError = onDiscard();
                  if (discardError) setError(discardError);
                }}>Discard workout</button>
                <button type="button" className="btn mini ghost" onClick={() => setConfirmingDiscard(false)}>Keep workout</button>
              </div>
            </section>
          )}
        </div>
      )}
      </MoneyGoalDialog>
      {notesOpen && (
        <MoneyGoalDialog
          title="Workout notes"
          labelledBy="strength-guided-notes-title"
          titleId="strength-guided-notes-title"
          closeLabel="Close workout notes"
          dialogClassName="strength-guided-notes-dialog"
          bodyClassName="strength-guided-notes"
          stopEscapePropagation
          closeOnEscape
          dismissOnBackdrop
          onClose={() => setNotesOpen(false)}
        >
          <label className="strength-form-field">Notes for {exercise.name}
            <textarea maxLength={1000} value={exerciseNotesDraft}
              onChange={event => setExerciseNotesDraft(event.currentTarget.value)} />
          </label>
          <label className="strength-form-field">Workout notes
            <textarea maxLength={1000} value={workoutNotesDraft}
              onChange={event => setWorkoutNotesDraft(event.currentTarget.value)} />
          </label>
          {error && <p className="strength-form-error" role="alert">{error}</p>}
          <div className="money-goal-dialog__actions">
            <button type="button" className="btn mini ghost" onClick={() => setNotesOpen(false)}>Cancel</button>
            <button type="button" className="btn mini" onClick={saveNotes}>Done</button>
          </div>
        </MoneyGoalDialog>
      )}
    </>
  );
}

function sessionInputKey(exerciseId: string, setId: string): string {
  return `${exerciseId}:${setId}`;
}

function referenceInputChanges(
  set: StrengthGuidedSessionDraft['exercises'][number]['sets'][number],
  sourceEquipment: string,
  currentEquipment: string,
  targetLoadMeaning: StrengthLoadMeaning | undefined,
  preferredWeightUnit: 'lb' | 'kg'
): SetInput | null {
  if (set.status !== 'performed' || sourceEquipment !== currentEquipment) return null;
  const actualReps = set.actualReps;
  if (!isValidStrengthReps(actualReps)) return null;
  const actualLoad = set.actualLoad;

  if (targetLoadMeaning === 'bodyweight') {
    if (actualLoad !== undefined && actualLoad.kind !== 'bodyweight') return null;
    return {
      reps: String(actualReps),
      durationMinutes: '',
      durationSeconds: '',
      load: '',
      meaning: 'bodyweight',
      unit: preferredWeightUnit,
      loadSource: 'user'
    };
  }

  if (actualLoad?.kind !== 'external'
    || actualLoad.meaning !== targetLoadMeaning
    || !Number.isFinite(actualLoad.value)
    || actualLoad.value < 0
    || actualLoad.value > 10_000) return null;
  const displayLoad = convertStrengthLoad(actualLoad, preferredWeightUnit);
  if (displayLoad.kind !== 'external' || displayLoad.value > 10_000) return null;
  return {
    reps: String(actualReps),
    durationMinutes: '',
    durationSeconds: '',
    load: String(displayLoad.value),
    meaning: displayLoad.meaning,
    unit: displayLoad.unit,
    loadSource: 'user'
  };
}

function PerformanceReference({
  children,
  accessibleName,
  onCopy
}: {
  children: ReactNode;
  accessibleName?: string;
  onCopy?: () => void;
}) {
  if (accessibleName && onCopy) {
    return (
      <button type="button" className="strength-guided__performance"
        aria-label={accessibleName} onClick={onCopy}>
        {children}
      </button>
    );
  }
  return <div className="strength-guided__performance">{children}</div>;
}

function previousPerformedLoad(
  previous: ReturnType<typeof selectPreviousStrengthSetValues>,
  exerciseId: string,
  setIndex: number
): StrengthLoad | undefined {
  const previousSet = previous?.workout.exercises?.find(item => item.id === exerciseId)?.sets[setIndex];
  return previousSet?.status === 'performed' && previousSet.actualLoad !== undefined
    ? previous?.load
    : undefined;
}

function latestPerformedLoad(
  session: StrengthGuidedSessionDraft,
  exerciseId: string,
  loadMeaning: StrengthLoadMeaning | undefined,
  preferredWeightUnit: 'lb' | 'kg'
): StrengthLoad | undefined {
  if (!loadMeaning || loadMeaning === 'bodyweight') return undefined;
  const latestSet = latestPerformedSet(session, exerciseId);
  const load = latestSet?.actualLoad;
  if (load?.kind !== 'external' || load.meaning !== loadMeaning) return undefined;
  const converted = convertStrengthLoad(load, preferredWeightUnit);
  return converted.kind === 'external' ? converted : undefined;
}

function latestPerformedSet(
  session: StrengthGuidedSessionDraft,
  exerciseId: string
): Extract<StrengthGuidedSessionDraft['exercises'][number]['sets'][number], { status: 'performed' }> | undefined {
  return session.exercises.find(item => item.id === exerciseId)?.sets
    .filter((item): item is Extract<
      StrengthGuidedSessionDraft['exercises'][number]['sets'][number],
      { status: 'performed' }
    > => item.status === 'performed')
    .sort((left, right) => (right.confirmedAt ?? '').localeCompare(left.confirmedAt ?? ''))[0];
}

function isValidStrengthReps(reps: number | undefined): reps is number {
  return typeof reps === 'number' && Number.isInteger(reps) && reps >= 1 && reps <= 1000;
}

function isOrdinaryWorkingSet(
  set: StrengthGuidedSessionDraft['exercises'][number]['sets'][number],
  isTimedSet: boolean
): boolean {
  return !isTimedSet && set.label === undefined;
}

function loadsEqual(left: StrengthLoad | null | undefined, right: StrengthLoad | null | undefined): boolean {
  if (!left || !right) return left === right;
  if (left.kind !== right.kind) return false;
  if (left.kind === 'bodyweight' || right.kind === 'bodyweight') return true;
  const convertedRight = convertStrengthLoad(right, left.unit);
  return convertedRight.kind === 'external'
    && left.meaning === convertedRight.meaning
    && left.value === convertedRight.value;
}

function createInput(
  set: StrengthGuidedSessionDraft['exercises'][number]['sets'][number],
  previous: ReturnType<typeof selectPreviousStrengthSetValues>,
  preferredWeightUnit: 'lb' | 'kg' = 'lb',
  loadMeaning?: StrengthLoadMeaning,
  previousLoad?: StrengthLoad,
  currentWorkoutLoad?: StrengthLoad,
  latestWorkoutSet?: StrengthGuidedSessionDraft['exercises'][number]['sets'][number],
  ordinaryWorkingSet = false
): SetInput {
  const isPerformed = set.status === 'performed';
  const autoFillPair = !isPerformed && set.status === 'pending' && ordinaryWorkingSet
    ? chooseOrdinaryWorkingSetPair(set, latestWorkoutSet, loadMeaning, preferredWeightUnit)
    : null;
  const load = isPerformed ? set.actualLoad : undefined;
  const defaultCarryLoad = autoFillPair
    ? autoFillPair.source === 'completed' ? autoFillPair.load : undefined
    : previousLoad ?? currentWorkoutLoad;
  const carriedLoad = load === undefined ? defaultCarryLoad : undefined;
  const initialLoad = load ?? defaultCarryLoad ?? set.targetLoad;
  const displayLoad = initialLoad?.kind === 'external'
    ? convertStrengthLoad(initialLoad, preferredWeightUnit)
    : initialLoad;
  const reps = isPerformed ? set.actualReps
    : autoFillPair ? autoFillPair.reps
      : previous?.reps ?? set.targetReps;
  const durationSeconds = set.status === 'performed' && set.actualDurationSeconds !== undefined
    ? set.actualDurationSeconds : 0;
  return {
    reps: reps === undefined ? '' : String(reps),
    durationMinutes: durationSeconds ? String(Math.floor(durationSeconds / 60)) : '',
    durationSeconds: durationSeconds ? String(durationSeconds % 60) : '',
    load: displayLoad?.kind === 'external' ? String(displayLoad.value) : '',
    meaning: displayLoad?.kind === 'external' ? displayLoad.meaning
      : displayLoad?.kind === 'bodyweight' ? 'bodyweight'
        : loadMeaning ?? '',
    unit: displayLoad?.kind === 'external' ? displayLoad.unit : preferredWeightUnit,
    loadSource: load !== undefined ? 'confirmed' : carriedLoad !== undefined ? 'carried' : 'fallback'
  };
}

function chooseOrdinaryWorkingSetPair(
  plannedSet: StrengthGuidedSessionDraft['exercises'][number]['sets'][number],
  completedSet: StrengthGuidedSessionDraft['exercises'][number]['sets'][number] | undefined,
  loadMeaning: StrengthLoadMeaning | undefined,
  preferredWeightUnit: 'lb' | 'kg'
): { load?: StrengthLoad; reps?: number; source: 'planned' | 'completed' } {
  const plannedLoad = plannedSet.targetLoad;
  const plannedReps = plannedSet.targetReps;
  if (!completedSet || completedSet.status !== 'performed'
    || !isValidStrengthReps(completedSet.actualReps)) {
    return {
      ...(plannedLoad === undefined ? {} : { load: plannedLoad }),
      ...(plannedReps === undefined ? {} : { reps: plannedReps }),
      source: 'planned'
    };
  }

  const completedLoad = completedSet.actualLoad;
  const isBodyweight = loadMeaning === 'bodyweight' || plannedLoad?.kind === 'bodyweight';
  if (isBodyweight) {
    if (completedLoad !== undefined && completedLoad.kind !== 'bodyweight') {
      return {
        ...(plannedLoad === undefined ? {} : { load: plannedLoad }),
        ...(plannedReps === undefined ? {} : { reps: plannedReps }),
        source: 'planned'
      };
    }
    return completedSet.actualReps > (plannedReps ?? 0)
      ? {
        ...(plannedLoad === undefined ? {} : { load: plannedLoad }),
        reps: completedSet.actualReps,
        source: 'completed'
      }
      : {
        ...(plannedLoad === undefined ? {} : { load: plannedLoad }),
        ...(plannedReps === undefined ? {} : { reps: plannedReps }),
        source: 'planned'
      };
  }

  if (completedLoad?.kind !== 'external'
    || loadMeaning !== undefined && completedLoad.meaning !== loadMeaning
    || plannedLoad?.kind === 'external' && plannedLoad.meaning !== completedLoad.meaning) {
    return {
      ...(plannedLoad === undefined ? {} : { load: plannedLoad }),
      ...(plannedReps === undefined ? {} : { reps: plannedReps }),
      source: 'planned'
    };
  }

  const convertedCompletedLoad = convertStrengthLoad(completedLoad, preferredWeightUnit);
  const convertedPlannedLoad = plannedLoad?.kind === 'external'
    ? convertStrengthLoad(plannedLoad, preferredWeightUnit)
    : undefined;
  if (convertedCompletedLoad.kind !== 'external'
    || convertedPlannedLoad && convertedPlannedLoad.kind !== 'external') {
    return {
      ...(plannedLoad === undefined ? {} : { load: plannedLoad }),
      ...(plannedReps === undefined ? {} : { reps: plannedReps }),
      source: 'planned'
    };
  }

  const completedOutperformsPlan = !convertedPlannedLoad
    || convertedCompletedLoad.value > convertedPlannedLoad.value
    || convertedCompletedLoad.value === convertedPlannedLoad.value
      && completedSet.actualReps > (plannedReps ?? 0);
  return completedOutperformsPlan
    ? { load: convertedCompletedLoad, reps: completedSet.actualReps, source: 'completed' }
    : {
      ...(plannedLoad === undefined ? {} : { load: plannedLoad }),
      ...(plannedReps === undefined ? {} : { reps: plannedReps }),
      source: 'planned'
    };
}

function readLoad(input: SetInput, target?: StrengthLoad, actual?: StrengthLoad): StrengthLoad | null | undefined {
  const type = actual ?? target;
  if (type?.kind === 'bodyweight' || input.meaning === 'bodyweight') return { kind: 'bodyweight' };
  if (input.load.trim() === '') return undefined;
  if (!input.meaning) return null;
  const value = Number(input.load);
  if (input.load.trim() === '' || !Number.isFinite(value) || value < 0 || value > 10000) return null;
  if (input.meaning !== 'total' && input.meaning !== 'per-dumbbell' && input.meaning !== 'per-side') return null;
  return { kind: 'external', meaning: input.meaning, value, unit: input.unit };
}

function localSessionDateTime(session: StrengthGuidedSessionDraft): { date: string; time: string } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: session.timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23'
  }).formatToParts(new Date(session.startedAt));
  const value = (type: string) => parts.find(part => part.type === type)?.value ?? '';
  return {
    date: `${value('year')}-${value('month')}-${value('day')}`,
    time: `${value('hour')}:${value('minute')}`
  };
}

function formatReviewDateTime(session: StrengthGuidedSessionDraft): string {
  const { date, time } = localSessionDateTime(session);
  const dateValue = new Date(`${date}T${time}:00`);
  if (!Number.isFinite(dateValue.getTime())) return `${date} · ${time}`;
  try {
    const dateLabel = new Intl.DateTimeFormat('en-US', {
      timeZone: session.timeZone,
      month: 'short',
      day: 'numeric',
      year: 'numeric'
    }).format(new Date(session.startedAt));
    const timeLabel = new Intl.DateTimeFormat('en-US', {
      timeZone: session.timeZone,
      hour: 'numeric',
      minute: '2-digit'
    }).format(new Date(session.startedAt));
    return `${dateLabel} · ${timeLabel}`;
  } catch {
    return `${date} · ${time}`;
  }
}

function formatLoad(load: StrengthLoad, preferredWeightUnit: 'lb' | 'kg' = 'lb'): string {
  if (load.kind === 'bodyweight') return 'Bodyweight';
  if (load.kind !== 'external') return 'Bodyweight';
  const displayLoad = load.unit === preferredWeightUnit ? load : convertStrengthLoad(load, preferredWeightUnit);
  if (displayLoad.kind !== 'external') return 'Bodyweight';
  return `${displayLoad.value} ${displayLoad.unit} ${loadMeaningName(displayLoad.meaning)}`;
}

function loadMeaningName(meaning: 'total' | 'per-dumbbell' | 'per-side'): string {
  return meaning === 'total' ? 'total' : meaning === 'per-dumbbell' ? 'per dumbbell' : 'per side';
}

function formatSet(
  set: StrengthGuidedSessionDraft['exercises'][number]['sets'][number],
  preferredWeightUnit: 'lb' | 'kg' = 'lb'
): string {
  const label = set.label ? `${set.label} · ` : '';
  if (set.measurement?.kind === 'duration') {
    if (set.status !== 'performed') return `${label}${formatDuration(set.measurement.targetDurationSeconds)} planned`;
    return `${label}${formatDuration(set.actualDurationSeconds ?? 0)} time`;
  }
  if (set.status !== 'performed') {
    return set.targetReps === undefined ? `${label}Not performed` : `${label}${set.targetReps} reps planned`;
  }
  return `${label}${set.actualLoad ? `${formatLoad(set.actualLoad, preferredWeightUnit)} × ` : ''}${set.actualReps ?? 'Reps unavailable'} reps`;
}

function formatReferencePerformance(
  set: StrengthGuidedSessionDraft['exercises'][number]['sets'][number],
  preferredWeightUnit: 'lb' | 'kg'
): string {
  const label = set.label ? `${set.label} · ` : '';
  if (set.measurement?.kind === 'duration') {
    return set.status === 'performed'
      ? `${label}${formatDuration(set.actualDurationSeconds ?? 0)}`
      : `${label}${formatDuration(set.measurement.targetDurationSeconds)} planned`;
  }
  if (set.status !== 'performed') {
    return set.targetReps === undefined ? `${label}Not performed` : `${label}${set.targetReps} reps planned`;
  }
  const reps = `${set.actualReps ?? 'Reps unavailable'} reps`;
  if (set.actualLoad?.kind !== 'external') return `${label}${reps}`;
  const displayLoad = convertStrengthLoad(set.actualLoad, preferredWeightUnit);
  return displayLoad.kind === 'external'
    ? `${label}${displayLoad.value} ${displayLoad.unit} × ${reps}`
    : `${label}${reps}`;
}

function formatReferenceExerciseContext(
  exercise: StrengthGuidedSessionDraft['exercises'][number],
  set: StrengthGuidedSessionDraft['exercises'][number]['sets'][number],
  preferredWeightUnit: 'lb' | 'kg'
): string {
  const actualLoad = set.status === 'performed' ? set.actualLoad : undefined;
  const load = actualLoad ?? set.targetLoad;
  if (load?.kind === 'bodyweight' || exercise.loadMeaning === 'bodyweight') {
    return `${exercise.equipment} · Bodyweight`;
  }
  const externalLoad = load?.kind === 'external'
    ? convertStrengthLoad(load, preferredWeightUnit)
    : undefined;
  const meaning = exercise.loadMeaning
    ?? (externalLoad?.kind === 'external' ? externalLoad.meaning : undefined);
  return [
    exercise.equipment,
    meaning ? loadMeaningName(meaning) : 'Load meaning not set',
    externalLoad?.kind === 'external' ? externalLoad.unit : undefined
  ].filter(Boolean).join(' · ');
}

function performedSetCount(session: StrengthGuidedSessionDraft): number {
  return countStatus(session, 'performed');
}

function SummaryMetric({
  count,
  singular,
  plural
}: {
  count: number;
  singular: string;
  plural: string;
}) {
  return (
    <div className="strength-guided__summary-metric">
      <strong className="strength-guided__summary-count">{count}</strong>
      <span className="strength-guided__summary-label">{count === 1 ? singular : plural}</span>
    </div>
  );
}

function countStatus(session: StrengthGuidedSessionDraft, status: 'pending' | 'skipped' | 'performed'): number {
  return session.exercises.reduce((total, item) =>
    total + item.sets.filter(set => set.status === status).length, 0);
}

function restTimerMilliseconds(timer: StrengthSessionRestTimer, now = Date.now()): number {
  switch (timer.status) {
    case 'idle':
      return timer.durationSeconds * 1000;
    case 'running':
      return Math.max(0, Date.parse(timer.deadlineAt) - now);
    case 'paused':
      return timer.remainingMilliseconds;
    case 'complete':
      return 0;
  }
}

function formatRestClock(milliseconds: number): string {
  const totalSeconds = Math.ceil(Math.max(0, milliseconds) / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

function formatRestPreset(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  const remainder = seconds % 60;
  return `${minutes}:${String(remainder).padStart(2, '0')}`;
}

function formatDuration(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(whole / 3600);
  const minutes = Math.floor((whole % 3600) / 60);
  const remainder = whole % 60;
  return hours
    ? `${hours}:${String(minutes).padStart(2, '0')}:${String(remainder).padStart(2, '0')}`
    : `${String(minutes).padStart(2, '0')}:${String(remainder).padStart(2, '0')}`;
}
