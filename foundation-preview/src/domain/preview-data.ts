import type {
  FoundationCapabilities,
  FoundationLifecycle,
  RhythmAutomation
} from '../../../src/domain/capabilities.ts';
import type { MoneyGoal } from './money-goals.ts';
import type {
  RhythmFrequencyRecommendation,
  RhythmSchedule,
  RhythmScoringMetadata,
  RhythmTimeValue
} from './rhythm-schedule.ts';
import type { PrayerRequestPreview } from './prayer-session.ts';
import type { RhythmPriorityPeriod } from './rhythm-priority.ts';
import type { RhythmSnoozePeriod } from './rhythm-snooze.ts';
import { effectiveRhythmSchedule } from './rhythm-schedule.ts';
import { selectNextScheduledOccurrence } from './rhythm-occurrences.ts';
import { resolvePersonCategoryGroups } from './person-categories.ts';

export type FoundationPreview = {
  id: string;
  category: 'Faith' | 'Marriage' | 'Dating' | 'Parenting' | 'Health & Fitness' | 'Finances' | 'Friendships';
  categoryId: CategoryId;
  name: string;
  description: string;
  capabilities: FoundationCapabilities;
  lifecycle: FoundationLifecycle;
  sampleOnly?: boolean;
  iconId?: string;
  illustrativeScore?: number | null;
};

export type CategoryId = 'faith' | 'marriage' | 'dating' | 'parenting' | 'health' | 'finances' | 'friendships';

export type FoundationTerminology = {
  singular: string;
  plural: string;
};

const foundationTerminology: FoundationTerminology = {
  singular: 'Foundation',
  plural: 'Foundations'
};

export function foundationTerminologyForCategory(_categoryId?: string): FoundationTerminology {
  return foundationTerminology;
}

export const marriageFoundationIds = [
  'connection',
  'communication',
  'fun-adventure',
  'spiritual-growth',
  'partnership',
  'intimacy'
] as const;

export type MarriageFoundationId = (typeof marriageFoundationIds)[number];

export function isMarriageFoundationId(value: unknown): value is MarriageFoundationId {
  return typeof value === 'string' && marriageFoundationIds.some(id => id === value);
}

export const datingFoundationIds = [
  'dating-connection',
  'dating-communication',
  'dating-fun-adventure',
  'dating-trust-honesty',
  'dating-shared-faith',
  'dating-direction'
] as const;

export type GoalPreview = MoneyGoal;

export type MarriageRhythmGroupId = 'daily' | 'weekly' | 'seasonal';
export type MarriageRhythmSuggestion = {
  templateId: string;
  rhythm: RhythmPreview;
  scheduleHint: string;
  recommendedFrequency: RhythmFrequencyRecommendation;
  frequencyGuidance?: string;
  sourceSampleRhythmId?: string;
};

export type CategoryRhythmSuggestionGroupDefinition = {
  id: string;
  title: string;
  subtitle: string;
};

export type CategoryRhythmSuggestionTemplate = {
  sourceId: string;
  groupId: string;
  title: string;
  description: string;
  cadence: string;
  scheduleHint: string;
  recommendedFrequency: RhythmFrequencyRecommendation;
  iconId: string;
  primaryFoundationId: string;
  secondaryFoundationIds: readonly string[];
  frequencyGuidance?: string;
};

export type HealthFitnessRhythmSuggestionTemplate = CategoryRhythmSuggestionTemplate & {
  timeOfDay: RhythmTimeValue;
  schedule?: RhythmSchedule;
  healthLogCapability: 'weight' | 'cardio' | 'workout';
  healthRunTarget?: HealthRunTarget;
  healthCardioActivityType?: HealthCardioActivityType;
  healthWorkoutMode?: 'recommended' | 'specific';
};

export const healthFitnessRhythmSuggestionGroups: readonly CategoryRhythmSuggestionGroupDefinition[] = [
  { id: 'daily', title: 'Daily', subtitle: 'Build simple routines around your health.' },
  { id: 'weekly', title: 'Weekly', subtitle: 'Make regular time for strength and cardio.' },
  { id: 'seasonal', title: 'Seasonal & Annual', subtitle: 'Plan check-ins and repeatable benchmarks.' }
];

export const healthFitnessRhythmSuggestions: readonly HealthFitnessRhythmSuggestionTemplate[] = [
  {
    sourceId: 'health.morning-weigh-in',
    groupId: 'daily',
    title: 'Morning weigh-in',
    description: 'Record a weigh-in in your preferred unit.',
    cadence: 'Daily',
    scheduleHint: 'Daily · Early morning',
    recommendedFrequency: 'daily',
    iconId: 'health-weight',
    primaryFoundationId: 'health-weight',
    secondaryFoundationIds: [],
    timeOfDay: 'early-morning',
    schedule: { frequency: 'daily' },
    healthLogCapability: 'weight'
  },
  {
    sourceId: 'health.strength-training',
    groupId: 'weekly',
    title: 'Strength training',
    description: 'Build a steady strength routine with a suggested or saved workout.',
    cadence: 'Weekly',
    scheduleHint: 'Monday–Thursday · Afternoon',
    recommendedFrequency: 'weekly',
    iconId: 'health-strength',
    primaryFoundationId: 'health-strength',
    secondaryFoundationIds: [],
    timeOfDay: 'afternoon',
    schedule: { frequency: 'weekly', weekdays: [1, 2, 3, 4] },
    healthLogCapability: 'workout',
    healthWorkoutMode: 'recommended'
  },
  {
    sourceId: 'health.saturday-long-run',
    groupId: 'weekly',
    title: 'Saturday long run',
    description: 'Set aside time for a run and record the distance you cover.',
    cadence: 'Weekly',
    scheduleHint: 'Saturday · Morning',
    recommendedFrequency: 'weekly',
    iconId: 'health-cardio',
    primaryFoundationId: 'health-cardio',
    secondaryFoundationIds: [],
    timeOfDay: 'morning',
    schedule: { frequency: 'weekly', weekdays: [6] },
    healthLogCapability: 'cardio'
  },
  {
    sourceId: 'health.easy-5k',
    groupId: 'weekly',
    title: 'Easy 5K',
    description: 'Log an easy run and enter the distance you actually cover.',
    cadence: 'Weekly',
    scheduleHint: 'Wednesday · Afternoon · 5 km target',
    recommendedFrequency: 'weekly',
    iconId: 'health-cardio',
    primaryFoundationId: 'health-cardio',
    secondaryFoundationIds: [],
    timeOfDay: 'afternoon',
    schedule: { frequency: 'weekly', weekdays: [3] },
    healthLogCapability: 'cardio',
    healthRunTarget: { distance: 5, unit: 'km' }
  },
  {
    sourceId: 'health.annual-10k',
    groupId: 'seasonal',
    title: 'Annual 10K',
    description: 'Choose a date for your annual 10K and record the distance you run.',
    cadence: 'Yearly',
    scheduleHint: 'Annually · Morning · Choose a date',
    recommendedFrequency: 'yearly',
    iconId: 'health-cardio',
    primaryFoundationId: 'health-cardio',
    secondaryFoundationIds: [],
    timeOfDay: 'morning',
    healthLogCapability: 'cardio',
    healthRunTarget: { distance: 10, unit: 'km' }
  },
  {
    sourceId: 'health.seasonal-strength-check-in',
    groupId: 'seasonal',
    title: 'Seasonal strength check-in',
    description: 'Choose a saved workout to repeat as a strength benchmark.',
    cadence: 'Quarterly',
    scheduleHint: 'Quarterly · Afternoon · Choose a start date',
    recommendedFrequency: 'quarterly',
    iconId: 'health-strength',
    primaryFoundationId: 'health-strength',
    secondaryFoundationIds: [],
    timeOfDay: 'afternoon',
    healthLogCapability: 'workout',
    healthWorkoutMode: 'specific'
  }
];

export const parentingRhythmSuggestionGroups: readonly CategoryRhythmSuggestionGroupDefinition[] = [
  { id: 'daily-connection', title: 'Daily Connection', subtitle: 'Small moments of attention and conversation.' },
  { id: 'weekly-regular', title: 'Weekly & Regular', subtitle: 'Make room for steady connection and support.' },
  { id: 'seasonal-annual', title: 'Seasonal & Annual', subtitle: 'Plan for meaningful time and milestones.' }
];

export const parentingRhythmSuggestions: readonly CategoryRhythmSuggestionTemplate[] = [
  {
    sourceId: 'parenting.daily-connection',
    groupId: 'daily-connection',
    title: 'Daily Connection',
    description: 'Give your child a little undivided attention.',
    cadence: 'Daily',
    scheduleHint: 'Daily · Flexible',
    recommendedFrequency: 'daily',
    iconId: 'parenting-connection-belonging',
    primaryFoundationId: 'parenting-connection-belonging',
    secondaryFoundationIds: []
  },
  {
    sourceId: 'parenting.walk-together',
    groupId: 'weekly-regular',
    title: 'Walk Together',
    description: 'Take a walk and make room for easy conversation.',
    cadence: 'Weekly',
    scheduleHint: 'Weekly · Flexible',
    recommendedFrequency: 'weekly',
    iconId: 'parenting-connection-belonging',
    primaryFoundationId: 'parenting-connection-belonging',
    secondaryFoundationIds: ['parenting-communication-trust']
  },
  {
    sourceId: 'parenting.prayer-conversation',
    groupId: 'daily-connection',
    title: 'Prayer & Conversation',
    description: 'Share a prayer and talk about what matters.',
    cadence: 'Daily',
    scheduleHint: 'Daily · Flexible',
    recommendedFrequency: 'daily',
    iconId: 'parenting-spiritual-growth',
    primaryFoundationId: 'parenting-spiritual-growth',
    secondaryFoundationIds: ['parenting-communication-trust']
  },
  {
    sourceId: 'parenting.one-on-one-time',
    groupId: 'weekly-regular',
    title: 'One-on-One Time',
    description: 'Spend intentional time together doing something they enjoy.',
    cadence: 'Every 2 weeks',
    scheduleHint: 'Every 2 weeks · Flexible',
    recommendedFrequency: 'every-two-weeks',
    iconId: 'parenting-connection-belonging',
    primaryFoundationId: 'parenting-connection-belonging',
    secondaryFoundationIds: ['parenting-fun-memories']
  },
  {
    sourceId: 'parenting.encouraging-text',
    groupId: 'weekly-regular',
    title: 'Encouraging Text',
    description: 'Send a thoughtful message that recognizes their strengths or effort.',
    cadence: 'Weekly',
    scheduleHint: 'Weekly · Flexible',
    recommendedFrequency: 'weekly',
    iconId: 'parenting-encouragement-affirmation',
    primaryFoundationId: 'parenting-encouragement-affirmation',
    secondaryFoundationIds: []
  },
  {
    sourceId: 'parenting.call-catch-up',
    groupId: 'weekly-regular',
    title: 'Call & Catch Up',
    description: 'Make space to listen and hear how life is going.',
    cadence: 'Weekly',
    scheduleHint: 'Weekly · Flexible',
    recommendedFrequency: 'weekly',
    iconId: 'parenting-communication-trust',
    primaryFoundationId: 'parenting-communication-trust',
    secondaryFoundationIds: ['parenting-connection-belonging']
  },
  {
    sourceId: 'parenting.special-outing',
    groupId: 'seasonal-annual',
    title: 'Special Outing',
    description: 'Plan an outing and make a memory together.',
    cadence: 'Quarterly',
    scheduleHint: 'Quarterly · Flexible',
    recommendedFrequency: 'quarterly',
    iconId: 'parenting-fun-memories',
    primaryFoundationId: 'parenting-fun-memories',
    secondaryFoundationIds: []
  },
  {
    sourceId: 'parenting.teach-life-skill',
    groupId: 'seasonal-annual',
    title: 'Teach a Life Skill',
    description: 'Practice a useful skill together and share what you know.',
    cadence: 'Quarterly',
    scheduleHint: 'Quarterly · Flexible',
    recommendedFrequency: 'quarterly',
    iconId: 'parenting-guidance-equipping',
    primaryFoundationId: 'parenting-guidance-equipping',
    secondaryFoundationIds: []
  },
  {
    sourceId: 'parenting.life-stage-check-in',
    groupId: 'weekly-regular',
    title: 'Life-Stage Check-In',
    description: 'Listen and offer support through a change or new responsibility.',
    cadence: 'Weekly',
    scheduleHint: 'Weekly · Flexible recommendation',
    recommendedFrequency: 'weekly',
    frequencyGuidance: 'Weekly is a starting recommendation. Choose the day that works for you.',
    iconId: 'parenting-guidance-equipping',
    primaryFoundationId: 'parenting-guidance-equipping',
    secondaryFoundationIds: ['parenting-communication-trust']
  },
  {
    sourceId: 'parenting.trip-together',
    groupId: 'seasonal-annual',
    title: 'Trip Together',
    description: 'Set aside a day or overnight for time away together.',
    cadence: 'Yearly',
    scheduleHint: 'Yearly · Flexible',
    recommendedFrequency: 'yearly',
    iconId: 'parenting-fun-memories',
    primaryFoundationId: 'parenting-fun-memories',
    secondaryFoundationIds: ['parenting-connection-belonging']
  }
];

export const datingRhythmSuggestionGroups: readonly CategoryRhythmSuggestionGroupDefinition[] = [
  { id: 'connection', title: 'Connection', subtitle: 'Make room to feel known and close at a mutual pace.' },
  { id: 'communication', title: 'Communication', subtitle: 'Practice honest conversation and attentive listening.' },
  { id: 'fun-adventure', title: 'Fun & Adventure', subtitle: 'Enjoy shared experiences that fit both partners.' },
  { id: 'trust-honesty', title: 'Trust & Honesty', subtitle: 'Build reliability, openness, and emotional safety.' },
  { id: 'shared-faith', title: 'Shared Faith', subtitle: 'Explore faith together when it fits both partners.' },
  { id: 'direction', title: 'Direction', subtitle: 'Share intentions and hopes without rushing decisions.' }
];

export const datingRhythmSuggestions: readonly CategoryRhythmSuggestionTemplate[] = [
  {
    sourceId: 'dating.plan-date',
    groupId: 'connection',
    title: 'Plan a date together',
    description: 'Choose an activity and time that works for both partners.',
    cadence: 'Weekly',
    scheduleHint: 'Weekly · Choose a day',
    recommendedFrequency: 'weekly',
    iconId: 'connection',
    primaryFoundationId: 'dating-connection',
    secondaryFoundationIds: []
  },
  {
    sourceId: 'dating.meaningful-check-in',
    groupId: 'connection',
    title: 'Share a meaningful check-in',
    description: 'Set aside a little time to share what has felt important lately.',
    cadence: 'Daily',
    scheduleHint: 'Daily · Flexible',
    recommendedFrequency: 'daily',
    iconId: 'connection',
    primaryFoundationId: 'dating-connection',
    secondaryFoundationIds: []
  },
  {
    sourceId: 'dating.know-you-question',
    groupId: 'connection',
    title: 'Ask a question that helps us know each other better',
    description: 'Pick a question both partners feel comfortable exploring.',
    cadence: 'Weekly',
    scheduleHint: 'Weekly · Choose a day',
    recommendedFrequency: 'weekly',
    iconId: 'communication',
    primaryFoundationId: 'dating-connection',
    secondaryFoundationIds: ['dating-communication']
  },
  {
    sourceId: 'dating.distraction-free-conversation',
    groupId: 'communication',
    title: 'Have a distraction-free conversation',
    description: 'Set aside time to talk with notifications put away.',
    cadence: 'Weekly',
    scheduleHint: 'Weekly · Choose a day',
    recommendedFrequency: 'weekly',
    iconId: 'communication',
    primaryFoundationId: 'dating-communication',
    secondaryFoundationIds: []
  },
  {
    sourceId: 'dating.listen-without-interrupting',
    groupId: 'communication',
    title: 'Practice listening without interrupting',
    description: 'Take turns listening and reflecting back what you heard.',
    cadence: 'Weekly',
    scheduleHint: 'Weekly · Choose a day',
    recommendedFrequency: 'weekly',
    iconId: 'communication',
    primaryFoundationId: 'dating-communication',
    secondaryFoundationIds: []
  },
  {
    sourceId: 'dating.communication-check-in',
    groupId: 'communication',
    title: 'Check in on how we communicate',
    description: 'Talk about what is working and what you might adjust.',
    cadence: 'Monthly',
    scheduleHint: 'Monthly · Choose a date or weekday',
    recommendedFrequency: 'monthly',
    iconId: 'communication',
    primaryFoundationId: 'dating-communication',
    secondaryFoundationIds: []
  },
  {
    sourceId: 'dating.try-new-activity',
    groupId: 'fun-adventure',
    title: 'Try a new activity together',
    description: 'Choose something new that both partners are curious about.',
    cadence: 'Monthly',
    scheduleHint: 'Monthly · Choose a date or weekday',
    recommendedFrequency: 'monthly',
    iconId: 'fun-adventure',
    primaryFoundationId: 'dating-fun-adventure',
    secondaryFoundationIds: []
  },
  {
    sourceId: 'dating.take-turns-planning',
    groupId: 'fun-adventure',
    title: 'Take turns planning a date',
    description: 'Alternate choosing an outing that fits both partners’ schedules and comfort.',
    cadence: 'Every 2 weeks',
    scheduleHint: 'Every 2 weeks · Choose a day and start date',
    recommendedFrequency: 'every-two-weeks',
    iconId: 'fun-adventure',
    primaryFoundationId: 'dating-fun-adventure',
    secondaryFoundationIds: []
  },
  {
    sourceId: 'dating.explore-somewhere-new',
    groupId: 'fun-adventure',
    title: 'Explore somewhere new',
    description: 'Visit a place that is new to one or both partners.',
    cadence: 'Monthly',
    scheduleHint: 'Monthly · Choose a date or weekday',
    recommendedFrequency: 'monthly',
    iconId: 'fun-adventure',
    primaryFoundationId: 'dating-fun-adventure',
    secondaryFoundationIds: []
  },
  {
    sourceId: 'dating.commitments-check-in',
    groupId: 'trust-honesty',
    title: 'Check in on commitments we made',
    description: 'Review shared plans and clarify anything that needs follow-up.',
    cadence: 'Weekly',
    scheduleHint: 'Weekly · Choose a day',
    recommendedFrequency: 'weekly',
    iconId: 'partnership',
    primaryFoundationId: 'dating-trust-honesty',
    secondaryFoundationIds: []
  },
  {
    sourceId: 'dating.expectations',
    groupId: 'trust-honesty',
    title: 'Discuss expectations openly',
    description: 'Share expectations and make room for questions or differences.',
    cadence: 'Monthly',
    scheduleHint: 'Monthly · Choose a date or weekday',
    recommendedFrequency: 'monthly',
    iconId: 'communication',
    primaryFoundationId: 'dating-trust-honesty',
    secondaryFoundationIds: []
  },
  {
    sourceId: 'dating.boundaries',
    groupId: 'trust-honesty',
    title: 'Check in on personal boundaries',
    description: 'Talk about personal boundaries and respect each person’s comfort.',
    cadence: 'Monthly',
    scheduleHint: 'Monthly · Choose a date or weekday',
    recommendedFrequency: 'monthly',
    iconId: 'connection',
    primaryFoundationId: 'dating-trust-honesty',
    secondaryFoundationIds: []
  },
  {
    sourceId: 'dating.pray-together',
    groupId: 'shared-faith',
    title: 'Pray together',
    description: 'If it fits both partners, take a few minutes to pray together.',
    cadence: 'Weekly',
    scheduleHint: 'Weekly · Choose a day',
    recommendedFrequency: 'weekly',
    iconId: 'spiritual-growth',
    primaryFoundationId: 'dating-shared-faith',
    secondaryFoundationIds: []
  },
  {
    sourceId: 'dating.learning',
    groupId: 'shared-faith',
    title: 'Discuss something you are learning',
    description: 'Share a reflection from a book, service, or personal study.',
    cadence: 'Weekly',
    scheduleHint: 'Weekly · Choose a day',
    recommendedFrequency: 'weekly',
    iconId: 'spiritual-growth',
    primaryFoundationId: 'dating-shared-faith',
    secondaryFoundationIds: []
  },
  {
    sourceId: 'dating.gathering',
    groupId: 'shared-faith',
    title: 'Attend a faith gathering together',
    description: 'Choose a gathering that feels welcoming and aligns with your beliefs.',
    cadence: 'Weekly',
    scheduleHint: 'Weekly · Choose a day',
    recommendedFrequency: 'weekly',
    iconId: 'spiritual-growth',
    primaryFoundationId: 'dating-shared-faith',
    secondaryFoundationIds: []
  },
  {
    sourceId: 'dating.relationship-intentions',
    groupId: 'direction',
    title: 'Discuss relationship intentions',
    description: 'Share what each partner is looking for and invite questions.',
    cadence: 'Monthly',
    scheduleHint: 'Monthly · Choose a date or weekday',
    recommendedFrequency: 'monthly',
    iconId: 'partnership',
    primaryFoundationId: 'dating-direction',
    secondaryFoundationIds: []
  },
  {
    sourceId: 'dating.future-hopes',
    groupId: 'direction',
    title: 'Talk about future hopes',
    description: 'Share hopes for the future without needing to settle them now.',
    cadence: 'Monthly',
    scheduleHint: 'Monthly · Choose a date or weekday',
    recommendedFrequency: 'monthly',
    iconId: 'partnership',
    primaryFoundationId: 'dating-direction',
    secondaryFoundationIds: []
  },
  {
    sourceId: 'dating.expectations-align',
    groupId: 'direction',
    title: 'Check whether expectations still align',
    description: 'Talk openly about whether current expectations still feel mutual.',
    cadence: 'Every 3 months',
    scheduleHint: 'Every 3 months · Choose a date or weekday',
    recommendedFrequency: 'every-three-months',
    iconId: 'partnership',
    primaryFoundationId: 'dating-direction',
    secondaryFoundationIds: []
  }
];

export const faithRhythmSuggestionGroups: readonly CategoryRhythmSuggestionGroupDefinition[] = [
  { id: 'daily-regular', title: 'Daily & Regular', subtitle: 'Make room for daily practices and regular reflection.' },
  { id: 'weekly', title: 'Weekly', subtitle: 'Set aside time for worship, fasting and service.' },
  { id: 'monthly', title: 'Monthly', subtitle: 'Choose a recurring time for generous and faithful witness.' }
];

export const faithRhythmSuggestions: readonly CategoryRhythmSuggestionTemplate[] = [
  {
    sourceId: 'faith.sabbath',
    groupId: 'weekly',
    title: 'Sabbath',
    description: 'A full day of rest, delight, and presence with God and others.',
    cadence: 'Weekly',
    scheduleHint: 'Weekly · Flexible',
    recommendedFrequency: 'weekly',
    iconId: 'faith-sabbath',
    primaryFoundationId: 'faith-sabbath',
    secondaryFoundationIds: []
  },
  {
    sourceId: 'faith.pray-together',
    groupId: 'daily-regular',
    title: 'Pray Together',
    description: 'Share gratitude and prayer requests.',
    cadence: 'Daily',
    scheduleHint: 'Daily · Flexible',
    recommendedFrequency: 'daily',
    iconId: 'faith-prayer',
    primaryFoundationId: 'faith-prayer',
    secondaryFoundationIds: []
  },
  {
    sourceId: 'faith.fasting',
    groupId: 'weekly',
    title: 'Fasting',
    description: 'Voluntarily abstain from food to create space for God.',
    cadence: 'Weekly',
    scheduleHint: 'Weekly · Flexible',
    recommendedFrequency: 'weekly',
    iconId: 'faith-fasting',
    primaryFoundationId: 'faith-fasting',
    secondaryFoundationIds: []
  },
  {
    sourceId: 'faith.solitude-silence',
    groupId: 'daily-regular',
    title: 'Solitude & Silence',
    description: 'Withdraw from noise and distractions to be alone with God.',
    cadence: 'Select Days',
    scheduleHint: 'Select Days · Flexible',
    recommendedFrequency: 'select-days',
    iconId: 'faith-solitude',
    primaryFoundationId: 'faith-solitude',
    secondaryFoundationIds: []
  },
  {
    sourceId: 'faith.generosity-practice',
    groupId: 'monthly',
    title: 'Generosity Practice',
    description: 'Give money, time, or resources as an act of worship.',
    cadence: 'Monthly',
    scheduleHint: 'Monthly · Flexible',
    recommendedFrequency: 'monthly',
    iconId: 'faith-generosity',
    primaryFoundationId: 'faith-generosity',
    secondaryFoundationIds: []
  },
  {
    sourceId: 'faith.community-gathering',
    groupId: 'weekly',
    title: 'Community Gathering',
    description: 'Gather for worship, teaching, and life together.',
    cadence: 'Weekly',
    scheduleHint: 'Weekly · Flexible',
    recommendedFrequency: 'weekly',
    iconId: 'faith-community',
    primaryFoundationId: 'faith-community',
    secondaryFoundationIds: []
  },
  {
    sourceId: 'faith.serve-someone',
    groupId: 'weekly',
    title: 'Serve Someone',
    description: 'Use your gifts and time to serve others in love.',
    cadence: 'Weekly',
    scheduleHint: 'Weekly · Flexible',
    recommendedFrequency: 'weekly',
    iconId: 'faith-service',
    primaryFoundationId: 'faith-service',
    secondaryFoundationIds: []
  },
  {
    sourceId: 'faith.share-your-story',
    groupId: 'monthly',
    title: 'Share Your Story',
    description: 'Share your faith through words and actions.',
    cadence: 'Monthly',
    scheduleHint: 'Monthly · Flexible',
    recommendedFrequency: 'monthly',
    iconId: 'faith-witness',
    primaryFoundationId: 'faith-witness',
    secondaryFoundationIds: []
  },
  {
    sourceId: 'faith.bible-reading',
    groupId: 'daily-regular',
    title: 'Bible Reading',
    description: 'Read and reflect on Scripture, optionally following a reading plan.',
    cadence: 'Daily',
    scheduleHint: 'Daily · Flexible',
    recommendedFrequency: 'daily',
    iconId: 'faith-scripture',
    primaryFoundationId: 'faith-scripture',
    secondaryFoundationIds: []
  }
];

export type PersonPreview = {
  id: PersonId;
  displayName: string;
  avatarUrl?: string;
};

export type PersonId = string;
export type PersonPickerGroupId = 'marriage' | 'dating' | 'parenting' | 'friends';
export type HealthRunTarget = {
  distance: number;
  unit: 'km' | 'mi';
};

export type HealthCardioActivityType = 'walk' | 'run';

export type PersonPickerGroup = {
  id: PersonPickerGroupId;
  label: string;
  memberIds: readonly PersonId[];
  [key: string]: unknown;
};

export const syntheticPeople: readonly PersonPreview[] = [
  { id: 'sample-person-avery', displayName: 'Avery Brooks' },
  { id: 'sample-person-morgan', displayName: 'Morgan Reed' },
  { id: 'sample-person-jordan', displayName: 'Jordan Bell' }
];

export function createSamplePeople(): PersonPreview[] {
  return syntheticPeople.map(person => ({ ...person }));
}

const samplePersonPickerGroups: readonly PersonPickerGroup[] = [
  { id: 'marriage', label: 'Marriage', memberIds: ['sample-person-avery', 'sample-person-morgan'] },
  { id: 'dating', label: 'Dating partner', memberIds: [] },
  { id: 'parenting', label: 'Parenting', memberIds: ['sample-person-morgan', 'sample-person-jordan'] },
  { id: 'friends', label: 'Friends', memberIds: ['sample-person-avery', 'sample-person-jordan'] }
];

export const syntheticPersonPickerGroups: readonly PersonPickerGroup[] =
  resolvePersonCategoryGroups(samplePersonPickerGroups).groups;

export function createPersonPickerGroups(): PersonPickerGroup[] {
  return syntheticPersonPickerGroups.map(group => ({
    ...group,
    memberIds: group.id === 'friends' || group.id === 'dating' ? [] : [...group.memberIds]
  }));
}

export function personGroupMemberIds(
  groups: readonly PersonPickerGroup[],
  groupId: PersonPickerGroupId
): PersonId[] {
  return [...(groups.find(group => group.id === groupId)?.memberIds ?? [])];
}

export function setPersonGroupMembership(
  groups: readonly PersonPickerGroup[],
  groupId: PersonPickerGroupId,
  personId: PersonId,
  isMember: boolean
): PersonPickerGroup[] {
  if (isMember) {
    return groups.map(group => ({
      ...group,
      memberIds: group.id === groupId
        ? group.memberIds.includes(personId) ? [...group.memberIds] : [...group.memberIds, personId]
        : group.memberIds.filter(id => id !== personId)
    }));
  }
  return groups.map(group => {
    if (group.id !== groupId || group.memberIds.includes(personId) === isMember) return group;
    return {
      ...group,
      memberIds: group.memberIds.filter(id => id !== personId)
    };
  });
}

export function migrateLegacyFriendIdsIntoPeopleGroups(
  groups: readonly PersonPickerGroup[],
  friendIds: readonly PersonId[]
): PersonPickerGroup[] {
  return groups.map(group => ({
    ...group,
    memberIds: group.id === 'friends'
      ? [...friendIds]
      : [...group.memberIds]
  }));
}

export function validatePersonPickerGroups(
  value: unknown,
  people: readonly PersonPreview[] = syntheticPeople
): value is PersonPickerGroup[] {
  if (!validatePersonPickerGroupsStructure(value, people)) return false;
  const personIds = new Set((value as PersonPickerGroup[]).flatMap(group => group.memberIds));
  for (const personId of personIds) {
    if ((value as PersonPickerGroup[]).filter(group => group.memberIds.includes(personId)).length > 1) return false;
  }
  return true;
}

export function validatePersonPickerGroupsStructure(
  value: unknown,
  people: readonly PersonPreview[] = syntheticPeople
): value is PersonPickerGroup[] {
  return validatePersonPickerGroupsStructureForIds(
    value,
    people,
    syntheticPersonPickerGroups.map(group => group.id)
  );
}

export function migrateLegacyPersonPickerGroupsV53(
  value: unknown,
  people: readonly PersonPreview[]
): PersonPickerGroup[] | null {
  const legacyIds: readonly PersonPickerGroupId[] = ['marriage', 'parenting', 'friends'];
  if (!validatePersonPickerGroupsStructureForIds(value, people, legacyIds)) return null;
  const groups = value.map(group => ({ ...group, memberIds: [...group.memberIds] }));
  return [
    groups[0]!,
    { id: 'dating', label: 'Dating partner', memberIds: [] },
    ...groups.slice(1)
  ];
}

function validatePersonPickerGroupsStructureForIds(
  value: unknown,
  people: readonly PersonPreview[],
  ids: readonly PersonPickerGroupId[]
): value is PersonPickerGroup[] {
  if (!Array.isArray(value) || value.length !== ids.length) return false;
  const knownIds = new Set<PersonPickerGroupId>(ids);
  const knownPeople = new Set<PersonId>(people.map(person => person.id));
  const seenGroups = new Set<PersonPickerGroupId>();
  for (const candidate of value) {
    if (typeof candidate !== 'object' || candidate === null || Array.isArray(candidate)) return false;
    const group = candidate as Record<string, unknown>;
    if (typeof group.id !== 'string' || !knownIds.has(group.id as PersonPickerGroupId)
      || seenGroups.has(group.id as PersonPickerGroupId)
      || typeof group.label !== 'string' || group.label.trim().length === 0 || group.label.length > 80
      || !Array.isArray(group.memberIds)) return false;
    const members = group.memberIds;
    if (!members.every((id): id is PersonId => typeof id === 'string' && knownPeople.has(id as PersonId))
      || new Set(members).size !== members.length) return false;
    seenGroups.add(group.id as PersonPickerGroupId);
  }
  return seenGroups.size === knownIds.size;
}

export function personById(people: readonly PersonPreview[], id: PersonId): PersonPreview {
  const person = people.find(candidate => candidate.id === id);
  if (!person) throw new Error(`Unresolved Person ID: ${id}`);
  return person;
}

export const syntheticPrayerRequests: PrayerRequestPreview[] = [
  {
    id: 'sample-prayer-request-family',
    personId: 'sample-person-morgan',
    sharedWith: ['sample-person-jordan'],
    title: 'Patience during a busy week',
    details: 'Make room for rest and kind conversations.',
    status: 'active',
    timeOfDay: 'anytime',
    prayedCount: 1
  },
  {
    id: 'sample-prayer-request-friend',
    personId: 'sample-person-avery',
    title: 'Encouragement for a friend',
    details: 'Remember a friend facing a new season.',
    status: 'active',
    timeOfDay: 'afternoon',
    prayedCount: 0
  },
  {
    id: 'sample-prayer-request-answered',
    personId: 'sample-person-jordan',
    title: 'An answered request sample',
    status: 'answered',
    timeOfDay: 'morning',
    prayedCount: 2
  }
];

export type RhythmPreview = {
  id: string;
  title: string;
  cadence?: string | undefined;
  timeLabel?: string | undefined;
  automation: RhythmAutomation;
  status: 'Not confirmed' | 'Due today';
  description?: string | undefined;
  primaryFoundationId?: string | null;
  secondaryFoundationIds?: readonly string[];
  suggestionSourceId?: string;
  completionHistory?: readonly RhythmCompletion[] | undefined;
  marriageGroup?: MarriageRhythmGroupId;
  iconId?: string;
  illustrativeScore?: number | null | undefined;
  personIds?: readonly PersonId[];
  categoryIds?: readonly CategoryId[];
  schedule?: RhythmSchedule;
  scoring?: RhythmScoringMetadata;
  createdLocalDate?: string;
  createdLocalTime?: string;
  createdDueTime?: string;
  createdTimeZone?: string;
  dailyBackfillAllowed?: boolean;
  timeOfDay?: RhythmTimeValue;
  personal?: boolean;
  healthLogCapability?: 'weight' | 'cardio' | 'workout' | 'flexibility' | 'none' | null;
  healthRunTarget?: HealthRunTarget | null;
  healthCardioActivityType?: HealthCardioActivityType;
  alsoLogConnection?: boolean;
  planningLeadTime?: 'same-day' | '3-days' | '1-week' | '1-month' | { kind: 'custom-days'; days: number } | null;
  priority?: RhythmPriorityPeriod;
  snoozePeriods?: readonly RhythmSnoozePeriod[];
};

export type RhythmCompletion = {
  id: string;
  effectiveDate: string;
  localTime?: string;
  timeZone?: string;
  completedAt?: string;
  recordedAt?: string;
  memory?: string;
};

export const areas = [
  { id: 'faith', label: 'Faith' },
  { id: 'marriage', label: 'Marriage' },
  { id: 'dating', label: 'Dating' },
  { id: 'parenting', label: 'Parenting' },
  { id: 'health', label: 'Health & Fitness' },
  { id: 'finances', label: 'Finances' },
  { id: 'friendships', label: 'Friendships' }
] as const;

export const marriageFoundation: FoundationPreview = {
  id: 'marriage-connection',
  category: 'Marriage',
  categoryId: 'marriage',
  name: 'Connection',
  description: 'An ongoing foundation supported by small, intentional investments.',
  capabilities: {
    rhythms: true,
    numericGoals: false,
    completion: 'ongoing'
  },
  lifecycle: 'active'
};

const ongoingMarriageCapabilities: FoundationCapabilities = {
  rhythms: true,
  numericGoals: false,
  completion: 'ongoing'
};

export const healthFoundationDefinitions = [
  {
    id: 'health-strength',
    progressId: 'strength',
    title: 'Strength',
    description: 'Your training, workouts, and muscle balance.'
  },
  {
    id: 'health-cardio',
    progressId: 'cardio',
    title: 'Cardio',
    description: 'Your activity and weekly goals.'
  },
  {
    id: 'health-weight',
    progressId: 'weight',
    title: 'Weight',
    description: 'Your measurements and goal progress.'
  },
  {
    id: 'health-flexibility',
    progressId: 'flexibility',
    title: 'Flexibility',
    description: 'Consistency with your stretch schedule.'
  }
] as const;

export const healthFoundations: readonly FoundationPreview[] = healthFoundationDefinitions.map(definition => ({
  id: definition.id,
  category: 'Health & Fitness',
  categoryId: 'health',
  name: definition.title,
  description: definition.description,
  capabilities: ongoingMarriageCapabilities,
  lifecycle: 'active',
  iconId: definition.id
}));

export type MarriageExampleId = 'populated' | 'empty';

export type MarriageFixture = {
  id: MarriageExampleId;
  summary: {
    overallScore: number | null;
    rhythmScore: number | null;
    foundationScore: number | null;
  };
  foundations: FoundationPreview[];
  rhythms: RhythmPreview[];
  today: {
    topic: string;
    prompt: string;
  } | null;
  week: {
    startDate: string;
    todayDate: string;
    target: number;
  };
};

const marriageFoundationDetails = [
  {
    id: 'connection',
    category: 'Marriage',
    categoryId: 'marriage',
    name: 'Connection',
    description: 'Feeling known, loved, and emotionally close.',
    capabilities: ongoingMarriageCapabilities,
    lifecycle: 'active',
    iconId: 'connection'
  },
  {
    id: 'communication',
    category: 'Marriage',
    categoryId: 'marriage',
    name: 'Communication',
    description: 'Listening, understanding, and navigating life together.',
    capabilities: ongoingMarriageCapabilities,
    lifecycle: 'active',
    iconId: 'communication'
  },
  {
    id: 'fun-adventure',
    category: 'Marriage',
    categoryId: 'marriage',
    name: 'Fun & Adventure',
    description: 'Enjoying life together, laughter, and shared experiences.',
    capabilities: ongoingMarriageCapabilities,
    lifecycle: 'active',
    iconId: 'fun-adventure'
  },
  {
    id: 'spiritual-growth',
    category: 'Marriage',
    categoryId: 'marriage',
    name: 'Spiritual Growth',
    description: 'Shared faith, prayer, and spiritual growth.',
    capabilities: ongoingMarriageCapabilities,
    lifecycle: 'active',
    iconId: 'spiritual-growth'
  },
  {
    id: 'partnership',
    category: 'Marriage',
    categoryId: 'marriage',
    name: 'Partnership',
    description: 'Teamwork, support, and shared responsibilities.',
    capabilities: ongoingMarriageCapabilities,
    lifecycle: 'active',
    iconId: 'partnership'
  },
  {
    id: 'intimacy',
    category: 'Marriage',
    categoryId: 'marriage',
    name: 'Intimacy',
    description: 'Affection, romance, and physical closeness.',
    capabilities: ongoingMarriageCapabilities,
    lifecycle: 'active',
    iconId: 'intimacy'
  }
] satisfies FoundationPreview[];

const marriageFoundationScores: Record<string, number | null> = {
  connection: 82,
  communication: 76,
  'fun-adventure': 88,
  'spiritual-growth': 64,
  partnership: null,
  intimacy: 72
};

const populatedMarriageFoundations: FoundationPreview[] = marriageFoundationDetails.map(foundation => ({
  ...foundation,
  illustrativeScore: marriageFoundationScores[foundation.id] ?? null
}));

export const datingFoundations: readonly FoundationPreview[] = [
  {
    id: 'dating-connection',
    category: 'Dating',
    categoryId: 'dating',
    name: 'Connection',
    description: 'Feeling known, valued, and emotionally close as you get to know each other.',
    capabilities: ongoingMarriageCapabilities,
    lifecycle: 'active',
    iconId: 'connection'
  },
  {
    id: 'dating-communication',
    category: 'Dating',
    categoryId: 'dating',
    name: 'Communication',
    description: 'Honest listening, understanding, and handling hard conversations well.',
    capabilities: ongoingMarriageCapabilities,
    lifecycle: 'active',
    iconId: 'communication'
  },
  {
    id: 'dating-fun-adventure',
    category: 'Dating',
    categoryId: 'dating',
    name: 'Fun & Adventure',
    description: 'Enjoying life together, laughter, and shared experiences.',
    capabilities: ongoingMarriageCapabilities,
    lifecycle: 'active',
    iconId: 'fun-adventure'
  },
  {
    id: 'dating-trust-honesty',
    category: 'Dating',
    categoryId: 'dating',
    name: 'Trust & Honesty',
    description: 'Being reliable, transparent, and emotionally safe.',
    capabilities: ongoingMarriageCapabilities,
    lifecycle: 'active',
    iconId: 'partnership'
  },
  {
    id: 'dating-shared-faith',
    category: 'Dating',
    categoryId: 'dating',
    name: 'Shared Faith',
    description: 'Exploring faith together, encouraging each other, and heading the same direction spiritually.',
    capabilities: ongoingMarriageCapabilities,
    lifecycle: 'active',
    iconId: 'spiritual-growth'
  },
  {
    id: 'dating-direction',
    category: 'Dating',
    categoryId: 'dating',
    name: 'Direction',
    description: 'Being intentional and on the same page about where this is going.',
    capabilities: ongoingMarriageCapabilities,
    lifecycle: 'active',
    iconId: 'partnership'
  }
];

export const parentingFoundations: readonly FoundationPreview[] = [
  {
    id: 'parenting-connection-belonging',
    category: 'Parenting',
    categoryId: 'parenting',
    name: 'Connection & Belonging',
    description: 'Helping your child feel loved, included and connected.',
    capabilities: ongoingMarriageCapabilities,
    lifecycle: 'active',
    iconId: 'parenting-connection-belonging'
  },
  {
    id: 'parenting-communication-trust',
    category: 'Parenting',
    categoryId: 'parenting',
    name: 'Communication & Trust',
    description: 'Listening well and making room for honest conversation.',
    capabilities: ongoingMarriageCapabilities,
    lifecycle: 'active',
    iconId: 'parenting-communication-trust'
  },
  {
    id: 'parenting-fun-memories',
    category: 'Parenting',
    categoryId: 'parenting',
    name: 'Fun & Memories',
    description: 'Enjoying time together and making meaningful memories.',
    capabilities: ongoingMarriageCapabilities,
    lifecycle: 'active',
    iconId: 'parenting-fun-memories'
  },
  {
    id: 'parenting-spiritual-growth',
    category: 'Parenting',
    categoryId: 'parenting',
    name: 'Spiritual Growth',
    description: 'Sharing prayer, Scripture and conversations about faith.',
    capabilities: ongoingMarriageCapabilities,
    lifecycle: 'active',
    iconId: 'parenting-spiritual-growth'
  },
  {
    id: 'parenting-guidance-equipping',
    category: 'Parenting',
    categoryId: 'parenting',
    name: 'Guidance & Equipping',
    description: 'Offering practical skills, support and wisdom for life.',
    capabilities: ongoingMarriageCapabilities,
    lifecycle: 'active',
    iconId: 'parenting-guidance-equipping'
  },
  {
    id: 'parenting-encouragement-affirmation',
    category: 'Parenting',
    categoryId: 'parenting',
    name: 'Encouragement & Affirmation',
    description: 'Recognizing your child’s strengths, effort and growth.',
    capabilities: ongoingMarriageCapabilities,
    lifecycle: 'active',
    iconId: 'parenting-encouragement-affirmation'
  }
];

export const friendshipFoundations: readonly FoundationPreview[] = [
  {
    id: 'friendships-connection',
    category: 'Friendships',
    categoryId: 'friendships',
    name: 'Connection',
    description: 'Make time to be together, listen, and deepen your friendship.',
    capabilities: ongoingMarriageCapabilities,
    lifecycle: 'active',
    iconId: 'friendships-connection'
  },
  {
    id: 'friendships-encouragement',
    category: 'Friendships',
    categoryId: 'friendships',
    name: 'Encouragement',
    description: 'Reach out and brighten someone’s day.',
    capabilities: ongoingMarriageCapabilities,
    lifecycle: 'active',
    iconId: 'friendships-encouragement'
  },
  {
    id: 'friendships-fun-memories',
    category: 'Friendships',
    categoryId: 'friendships',
    name: 'Fun & Memories',
    description: 'Share experiences worth remembering.',
    capabilities: ongoingMarriageCapabilities,
    lifecycle: 'active',
    iconId: 'friendships-fun-memories'
  }
];

export const faithPractices: readonly FoundationPreview[] = [
  {
    id: 'faith-sabbath',
    category: 'Faith',
    categoryId: 'faith',
    name: 'Sabbath',
    description: 'Make room for rest, delight and time with God.',
    capabilities: ongoingMarriageCapabilities,
    lifecycle: 'active',
    iconId: 'faith-sabbath'
  },
  {
    id: 'faith-prayer',
    category: 'Faith',
    categoryId: 'faith',
    name: 'Prayer',
    description: 'Build a steady rhythm of prayer and listening.',
    capabilities: ongoingMarriageCapabilities,
    lifecycle: 'active',
    iconId: 'faith-prayer'
  },
  {
    id: 'faith-fasting',
    category: 'Faith',
    categoryId: 'faith',
    name: 'Fasting',
    description: 'Create space for God through intentional fasting.',
    capabilities: ongoingMarriageCapabilities,
    lifecycle: 'active',
    iconId: 'faith-fasting'
  },
  {
    id: 'faith-solitude',
    category: 'Faith',
    categoryId: 'faith',
    name: 'Solitude',
    description: 'Make room for quiet, reflection and listening.',
    capabilities: ongoingMarriageCapabilities,
    lifecycle: 'active',
    iconId: 'faith-solitude'
  },
  {
    id: 'faith-generosity',
    category: 'Faith',
    categoryId: 'faith',
    name: 'Generosity',
    description: 'Practice open-handed living with what you have.',
    capabilities: ongoingMarriageCapabilities,
    lifecycle: 'active',
    iconId: 'faith-generosity'
  },
  {
    id: 'faith-community',
    category: 'Faith',
    categoryId: 'faith',
    name: 'Community',
    description: 'Share worship, belonging and life with others.',
    capabilities: ongoingMarriageCapabilities,
    lifecycle: 'active',
    iconId: 'faith-community'
  },
  {
    id: 'faith-service',
    category: 'Faith',
    categoryId: 'faith',
    name: 'Service',
    description: 'Turn care for others into regular acts of service.',
    capabilities: ongoingMarriageCapabilities,
    lifecycle: 'active',
    iconId: 'faith-service'
  },
  {
    id: 'faith-witness',
    category: 'Faith',
    categoryId: 'faith',
    name: 'Witness',
    description: 'Live and share your faith with the people around you.',
    capabilities: ongoingMarriageCapabilities,
    lifecycle: 'active',
    iconId: 'faith-witness'
  },
  {
    id: 'faith-scripture',
    category: 'Faith',
    categoryId: 'faith',
    name: 'Scripture',
    description: 'Read and reflect on Scripture regularly.',
    capabilities: ongoingMarriageCapabilities,
    lifecycle: 'active',
    iconId: 'faith-scripture'
  }
];

const populatedMarriageRhythms = ([
  {
    id: 'sample-marriage-connection',
    title: 'Daily Connection',
    cadence: '5 times a week',
    timeLabel: 'Anytime',
    automation: 'manual',
    status: 'Due today',
    description: 'Make a little room each day to connect in a way that fits your life.',
    iconId: 'daily-connection',
    personIds: ['sample-person-avery', 'sample-person-morgan'],
    illustrativeScore: 82,
    marriageGroup: 'daily',
    primaryFoundationId: 'connection',
    secondaryFoundationIds: ['communication', 'intimacy'],
    completionHistory: [
      { id: 'sample-marriage-connection-2026-10-20', effectiveDate: '2026-10-20' },
      { id: 'sample-marriage-connection-2026-10-18', effectiveDate: '2026-10-18' },
      { id: 'sample-marriage-connection-2026-10-17', effectiveDate: '2026-10-17' }
    ]
  },
  {
    id: 'sample-marriage-date-night',
    title: 'Date Night',
    cadence: 'Weekly',
    timeLabel: 'Evening',
    automation: 'manual',
    status: 'Not confirmed',
    description: 'Enjoy intentional time together beyond responsibilities and logistics.',
    iconId: 'date-night',
    personIds: ['sample-person-avery', 'sample-person-morgan'],
    illustrativeScore: 68,
    marriageGroup: 'weekly',
    primaryFoundationId: 'fun-adventure',
    secondaryFoundationIds: ['connection'],
    completionHistory: [
      { id: 'sample-marriage-date-night-2026-10-16', effectiveDate: '2026-10-16' },
      { id: 'sample-marriage-date-night-2026-10-09', effectiveDate: '2026-10-09' }
    ]
  },
  {
    id: 'sample-marriage-prayer',
    title: 'Pray Together',
    cadence: 'Daily',
    timeLabel: 'Evening',
    automation: 'manual',
    status: 'Due today',
    description: 'Bring gratitude and needs before God together.',
    iconId: 'pray-together',
    personIds: ['sample-person-avery', 'sample-person-morgan'],
    illustrativeScore: 0,
    primaryFoundationId: 'spiritual-growth',
    secondaryFoundationIds: ['connection'],
    completionHistory: [],
    marriageGroup: 'daily'
  },
  {
    id: 'sample-marriage-dream',
    title: 'Dream Together',
    cadence: 'Quarterly',
    timeLabel: 'Anytime',
    automation: 'manual',
    status: 'Not confirmed',
    description: 'Talk about hopes, plans, and the next season of life.',
    iconId: 'dream-together',
    personIds: ['sample-person-avery', 'sample-person-morgan'],
    illustrativeScore: null,
    primaryFoundationId: 'partnership',
    secondaryFoundationIds: ['fun-adventure'],
    completionHistory: [
      { id: 'sample-marriage-dream-2026-10-12', effectiveDate: '2026-10-12' }
    ],
    marriageGroup: 'seasonal'
  }
] satisfies RhythmPreview[]).map<RhythmPreview>(rhythm => ({
  ...rhythm,
  categoryIds: ['marriage']
}));

export const marriageExampleFixtures: Record<MarriageExampleId, MarriageFixture> = {
  populated: {
    id: 'populated',
    summary: { overallScore: 78, rhythmScore: 68, foundationScore: 81 },
    foundations: populatedMarriageFoundations,
    rhythms: populatedMarriageRhythms,
    today: {
      topic: 'Unhurried conversation',
      prompt: 'What has been taking up the most space in your mind lately?'
    },
    week: { startDate: '2026-10-18', todayDate: '2026-10-21', target: 5 }
  },
  empty: {
    id: 'empty',
    summary: { overallScore: null, rhythmScore: null, foundationScore: null },
    foundations: marriageFoundationDetails.map(foundation => ({
      ...foundation,
      illustrativeScore: null
    })),
    rhythms: [],
    today: null,
    week: { startDate: '2026-10-18', todayDate: '2026-10-21', target: 5 }
  }
};

export const todayAreaIllustrativeScores: Partial<Record<(typeof areas)[number]['id'], number | null>> = {
  marriage: marriageExampleFixtures.populated.summary.overallScore
};

export function todayAreaScore(
  areaId: (typeof areas)[number]['id'],
  marriageExampleId: MarriageExampleId
): number | null {
  return areaId === 'marriage'
    ? marriageExampleFixtures[marriageExampleId].summary.overallScore
    : todayAreaIllustrativeScores[areaId] ?? null;
}

export const todayOverallIllustrativeScore = 87;

export const marriageFoundations = marriageExampleFixtures.populated.foundations;
export const marriageRhythms = marriageExampleFixtures.populated.rhythms;

const marriageSuggestionTemplateRows: {
  templateId: string;
  sourceSampleRhythmId?: string;
  title: string;
  description: string;
  cadence: string;
  timeLabel: string;
  marriageGroup: MarriageRhythmGroupId;
  iconId: string;
  primaryFoundationId: string;
  secondaryFoundationIds: string[];
  scheduleHint: string;
  recommendedFrequency: RhythmFrequencyRecommendation;
  frequencyGuidance?: string;
}[] = [
  {
    templateId: 'marriage.daily-connection',
    sourceSampleRhythmId: 'sample-marriage-connection',
    title: 'Daily Connection',
    description: 'Make a little room each day to connect in a way that fits your life.',
    cadence: '5 times a week',
    timeLabel: 'Anytime',
    marriageGroup: 'daily',
    iconId: 'daily-connection',
    primaryFoundationId: 'connection',
    secondaryFoundationIds: ['communication', 'intimacy'],
    scheduleHint: '5 times a week · Flexible',
    recommendedFrequency: 'select-days',
    frequencyGuidance: 'Choose the days you want; no weekdays are selected.'
  },
  {
    templateId: 'marriage.pray-together',
    sourceSampleRhythmId: 'sample-marriage-prayer',
    title: 'Pray Together',
    description: 'Bring gratitude and needs before God together.',
    cadence: 'Daily',
    timeLabel: 'Evening',
    marriageGroup: 'daily',
    iconId: 'pray-together',
    primaryFoundationId: 'spiritual-growth',
    secondaryFoundationIds: ['connection'],
    scheduleHint: 'Daily · Evening',
    recommendedFrequency: 'daily'
  },
  {
    templateId: 'marriage.date-night',
    sourceSampleRhythmId: 'sample-marriage-date-night',
    title: 'Date Night',
    description: 'Enjoy intentional time together beyond responsibilities and logistics.',
    cadence: 'Weekly',
    timeLabel: 'Evening',
    marriageGroup: 'weekly',
    iconId: 'date-night',
    primaryFoundationId: 'fun-adventure',
    secondaryFoundationIds: ['connection'],
    scheduleHint: 'Weekly · Evening',
    recommendedFrequency: 'weekly'
  },
  {
    templateId: 'marriage.marriage-check-in',
    title: 'Marriage Check-In',
    description: 'Share appreciation, listen to concerns, and choose one supportive next step.',
    cadence: 'Weekly',
    timeLabel: 'Anytime',
    marriageGroup: 'weekly',
    iconId: 'marriage-check-in',
    primaryFoundationId: 'communication',
    secondaryFoundationIds: ['partnership'],
    scheduleHint: 'Weekly · Flexible',
    recommendedFrequency: 'weekly'
  },
  {
    templateId: 'marriage.thoughtful-act-of-love',
    title: 'Thoughtful Act of Love',
    description: 'Choose a thoughtful action that helps your partner feel cared for.',
    cadence: 'Weekly',
    timeLabel: 'Anytime',
    marriageGroup: 'weekly',
    iconId: 'thoughtful-act-of-love',
    primaryFoundationId: 'partnership',
    secondaryFoundationIds: ['connection'],
    scheduleHint: 'Weekly · Flexible',
    recommendedFrequency: 'weekly'
  },
  {
    templateId: 'marriage.dream-together',
    sourceSampleRhythmId: 'sample-marriage-dream',
    title: 'Dream Together',
    description: 'Talk about hopes, plans, and the next season of life.',
    cadence: 'Quarterly',
    timeLabel: 'Anytime',
    marriageGroup: 'seasonal',
    iconId: 'dream-together',
    primaryFoundationId: 'partnership',
    secondaryFoundationIds: ['fun-adventure'],
    scheduleHint: 'Quarterly · Flexible',
    recommendedFrequency: 'quarterly'
  },
  {
    templateId: 'marriage.overnight-away',
    title: 'Overnight Away',
    description: 'Protect time away from the normal routine to reconnect.',
    cadence: 'Quarterly',
    timeLabel: 'Anytime',
    marriageGroup: 'seasonal',
    iconId: 'overnight-away',
    primaryFoundationId: 'fun-adventure',
    secondaryFoundationIds: ['intimacy'],
    scheduleHint: 'Quarterly · Flexible',
    recommendedFrequency: 'quarterly'
  },
  {
    templateId: 'marriage.marriage-enrichment',
    title: 'Marriage Enrichment',
    description: 'Make time to learn, reflect, and grow together.',
    cadence: 'Yearly',
    timeLabel: 'Anytime',
    marriageGroup: 'seasonal',
    iconId: 'marriage-enrichment',
    primaryFoundationId: 'communication',
    secondaryFoundationIds: ['partnership'],
    scheduleHint: 'Yearly · Flexible',
    recommendedFrequency: 'yearly'
  },
  {
    templateId: 'marriage.week-away-together',
    title: 'Week Away Together',
    description: 'Protect extended time together for rest, enjoyment, and connection.',
    cadence: 'Yearly',
    timeLabel: 'Anytime',
    marriageGroup: 'seasonal',
    iconId: 'week-away-together',
    primaryFoundationId: 'fun-adventure',
    secondaryFoundationIds: ['connection'],
    scheduleHint: 'Yearly · Flexible',
    recommendedFrequency: 'yearly'
  }
];

export const marriageRhythmSuggestions: readonly MarriageRhythmSuggestion[] =
  marriageSuggestionTemplateRows.map(template => {
    const source = template.sourceSampleRhythmId
      ? marriageRhythms.find(rhythm => rhythm.id === template.sourceSampleRhythmId)
      : undefined;
    return {
      templateId: template.templateId,
      scheduleHint: template.scheduleHint,
      recommendedFrequency: template.recommendedFrequency,
      ...(template.frequencyGuidance ? { frequencyGuidance: template.frequencyGuidance } : {}),
      ...(template.sourceSampleRhythmId ? { sourceSampleRhythmId: template.sourceSampleRhythmId } : {}),
      rhythm: {
        ...(source ?? {
          id: template.templateId,
          title: template.title,
          cadence: template.cadence,
          timeLabel: template.timeLabel,
          automation: 'manual' as const,
          status: 'Not confirmed' as const,
          description: template.description,
          iconId: template.iconId,
          personIds: ['sample-person-avery', 'sample-person-morgan'] as PersonId[],
          primaryFoundationId: template.primaryFoundationId,
          secondaryFoundationIds: template.secondaryFoundationIds
        }),
        id: template.templateId,
        title: template.title,
        cadence: template.cadence,
        timeLabel: template.timeLabel,
        description: template.description,
        iconId: template.iconId,
        marriageGroup: template.marriageGroup,
        personIds: ['sample-person-avery', 'sample-person-morgan'],
        primaryFoundationId: template.primaryFoundationId,
        secondaryFoundationIds: template.secondaryFoundationIds
      }
    };
  });

export const marriageRhythmGroups: {
  id: MarriageRhythmGroupId;
  title: string;
  subtitle: string;
}[] = [
  { id: 'daily', title: 'Daily Connection', subtitle: 'The little things that matter most.' },
  { id: 'weekly', title: 'Weekly Investment', subtitle: 'Protect time for your relationship.' },
  { id: 'seasonal', title: 'Seasonal & Annual', subtitle: 'Make room for deeper connection.' }
];

export function marriageFoundationCoverage(
  fixture: MarriageFixture,
  foundationId: string,
  rhythms: readonly RhythmPreview[] = fixture.rhythms
) {
  const associated = rhythmsSupportingFoundation(rhythms, foundationId);
  return {
    scored: associated.filter(rhythm => rhythm.illustrativeScore !== null && rhythm.illustrativeScore !== undefined).length,
    total: associated.length
  };
}

export function peopleForRhythm(
  rhythm: Pick<RhythmPreview, 'personIds'>,
  people: readonly PersonPreview[] = syntheticPeople
): PersonPreview[] {
  return (rhythm.personIds ?? []).flatMap(id => {
    const person = people.find(candidate => candidate.id === id);
    return person ? [person] : [];
  });
}

export function isValidPersonId(value: unknown): value is PersonId {
  return typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,159}$/.test(value);
}

export function validatePeopleCollection(value: unknown): value is PersonPreview[] {
  if (!Array.isArray(value)) return false;
  const seen = new Set<string>();
  for (const candidate of value) {
    if (typeof candidate !== 'object' || candidate === null || Array.isArray(candidate)) return false;
    const person = candidate as Record<string, unknown>;
    if (Object.keys(person).some(key => key !== 'id' && key !== 'displayName')
      || !isValidPersonId(person.id)
      || seen.has(person.id)
      || typeof person.displayName !== 'string'
      || person.displayName.trim().length === 0
      || person.displayName.length > 120) return false;
    seen.add(person.id);
  }
  return true;
}

export function marriageScoreCoverage(scores: readonly (number | null | undefined)[]) {
  return {
    scored: scores.filter(score => score !== null && score !== undefined).length,
    total: scores.length
  };
}

export function marriageWeekDays(fixture: MarriageFixture) {
  const dailyConnection = fixture.rhythms.find(rhythm => rhythm.id === 'sample-marriage-connection');
  const completedDates = new Set((dailyConnection?.completionHistory ?? []).map(event => event.effectiveDate));
  return Array.from({ length: 7 }, (_, index) => {
    const date = new Date(`${fixture.week.startDate}T12:00:00`);
    date.setDate(date.getDate() + index);
    const effectiveDate = [
      date.getFullYear(),
      String(date.getMonth() + 1).padStart(2, '0'),
      String(date.getDate()).padStart(2, '0')
    ].join('-');
    return {
      date: effectiveDate,
      label: date.toLocaleDateString('en-US', { weekday: 'short' }),
      state: effectiveDate === fixture.week.todayDate
        ? completedDates.has(effectiveDate) ? 'today-sample' as const : 'today' as const
        : completedDates.has(effectiveDate) ? 'sample' as const : 'quiet' as const
    };
  });
}

export function rhythmsSupportingFoundation(
  rhythmsToSelect: readonly RhythmPreview[],
  foundationId: string
): RhythmPreview[] {
  return rhythmsToSelect.filter(rhythm =>
    rhythm.primaryFoundationId === foundationId ||
    rhythm.secondaryFoundationIds?.includes(foundationId) === true
  );
}

export function orderedCompletions(
  history: readonly RhythmCompletion[] | undefined
): RhythmCompletion[] {
  return [...(history ?? [])].sort((a, b) =>
    b.effectiveDate.localeCompare(a.effectiveDate) || a.id.localeCompare(b.id)
  );
}

export function rhythmLastActivityLabel(
  rhythm: Pick<RhythmPreview, 'completionHistory'>,
  asOfDate: string
): string {
  const latest = orderedCompletions(rhythm.completionHistory?.filter(record =>
    record.effectiveDate <= asOfDate
  ))[0];
  if (!latest) return 'Never';
  return formatRhythmActivityDate(latest.effectiveDate, asOfDate);
}

export function formatRhythmActivityDate(activityDate: string, asOfDate: string): string {
  if (activityDate === asOfDate) return 'Today';
  const activityYear = Number(activityDate.slice(0, 4));
  const evaluationYear = Number(asOfDate.slice(0, 4));
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    ...(activityYear !== evaluationYear ? { year: 'numeric' as const } : {}),
    timeZone: 'UTC'
  }).format(new Date(`${activityDate}T12:00:00Z`));
}

export function rhythmLastTendedLabel(
  rhythm: Pick<RhythmPreview, 'completionHistory' | 'cadence' | 'schedule' | 'scoring' | 'createdLocalDate'>,
  completedToday = false,
  asOfDate?: string
): string {
  if (completedToday) return 'Tended today';
  const latest = orderedCompletions(rhythm.completionHistory?.filter(record =>
    asOfDate === undefined || record.effectiveDate <= asOfDate
  ))[0];
  if (latest) {
    return `Last tended ${new Date(`${latest.effectiveDate}T12:00:00`).toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric'
    })}`;
  }
  const schedule = effectiveRhythmSchedule(rhythm.schedule, rhythm.cadence);
  if (!schedule || !asOfDate) return rhythm.scoring ? 'Schedule unavailable' : 'Not yet tended';
  const next = selectNextScheduledOccurrence({
    schedule,
    ...(rhythm.scoring ? { scoring: rhythm.scoring } : {}),
    ...(rhythm.createdLocalDate ? { trackingStartDate: rhythm.createdLocalDate } : {}),
    asOfDate
  });
  if (next.kind === 'unavailable') return 'Schedule unavailable';
  if (next.kind === 'none') return 'No upcoming date';
  if (next.date === asOfDate) return 'Due today';
  const date = new Date(`${next.date}T12:00:00Z`).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC'
  });
  return `Next due ${date}`;
}

export const LEGACY_FINANCE_FOUNDATION_ID = 'finance-example-milestone';
export const FINANCE_PLANNING_SPENDING_ID = 'finance-planning-spending';
export const FINANCE_SAVING_RESERVES_ID = 'finance-saving-reserves';
export const FINANCE_DEBT_REDUCTION_ID = 'finance-debt-reduction';
export const FINANCE_INVESTING_FUTURE_ID = 'finance-investing-future';
export const FINANCE_GENEROSITY_ID = 'finance-generosity';

export function canonicalFoundationId(id: string): string {
  return id === LEGACY_FINANCE_FOUNDATION_ID ? FINANCE_SAVING_RESERVES_ID : id;
}

const financeFoundationCapabilities: FoundationCapabilities = {
  rhythms: true,
  numericGoals: true,
  completion: 'ongoing'
};

export const financeFoundations = [
  {
    id: FINANCE_PLANNING_SPENDING_ID,
    category: 'Finances',
    categoryId: 'finances',
    name: 'Planning & Spending',
    description: 'Give your money direction and spend intentionally.',
    capabilities: financeFoundationCapabilities,
    lifecycle: 'active',
    iconId: FINANCE_PLANNING_SPENDING_ID
  },
  {
    id: FINANCE_SAVING_RESERVES_ID,
    category: 'Finances',
    categoryId: 'finances',
    name: 'Saving & Reserves',
    description: 'Build a cushion and prepare for future needs.',
    capabilities: financeFoundationCapabilities,
    lifecycle: 'active',
    iconId: FINANCE_SAVING_RESERVES_ID
  },
  {
    id: FINANCE_DEBT_REDUCTION_ID,
    category: 'Finances',
    categoryId: 'finances',
    name: 'Debt Reduction',
    description: 'Make steady progress toward reducing debt.',
    capabilities: financeFoundationCapabilities,
    lifecycle: 'active',
    iconId: FINANCE_DEBT_REDUCTION_ID
  },
  {
    id: FINANCE_INVESTING_FUTURE_ID,
    category: 'Finances',
    categoryId: 'finances',
    name: 'Investing & Future',
    description: 'Give your longer-term financial plans regular attention.',
    capabilities: financeFoundationCapabilities,
    lifecycle: 'active',
    iconId: FINANCE_INVESTING_FUTURE_ID
  },
  {
    id: FINANCE_GENEROSITY_ID,
    category: 'Finances',
    categoryId: 'finances',
    name: 'Generosity',
    description: 'Make financial giving intentional.',
    capabilities: financeFoundationCapabilities,
    lifecycle: 'active',
    iconId: FINANCE_GENEROSITY_ID
  }
] satisfies readonly FoundationPreview[];

export const financeRhythmSuggestionGroups: readonly CategoryRhythmSuggestionGroupDefinition[] = [
  { id: 'weekly', title: 'Weekly', subtitle: 'Give regular attention to everyday money decisions.' },
  { id: 'monthly', title: 'Monthly', subtitle: 'Review balances and make intentional progress.' },
  { id: 'seasonal', title: 'Quarterly', subtitle: 'Check in on longer-term plans.' }
];

export const financeRhythmSuggestions: readonly CategoryRhythmSuggestionTemplate[] = [
  {
    sourceId: 'finances.review-budget',
    groupId: 'weekly',
    title: 'Review your budget',
    description: 'Review planned spending and adjust upcoming choices as needed.',
    cadence: 'Weekly',
    scheduleHint: 'Weekly · Flexible',
    recommendedFrequency: 'weekly',
    iconId: FINANCE_PLANNING_SPENDING_ID,
    primaryFoundationId: FINANCE_PLANNING_SPENDING_ID,
    secondaryFoundationIds: []
  },
  {
    sourceId: 'finances.transfer-savings',
    groupId: 'monthly',
    title: 'Transfer savings',
    description: 'Review your savings plan and record any transfer you choose to make.',
    cadence: 'Monthly',
    scheduleHint: 'Monthly · Flexible',
    recommendedFrequency: 'monthly',
    iconId: FINANCE_SAVING_RESERVES_ID,
    primaryFoundationId: FINANCE_SAVING_RESERVES_ID,
    secondaryFoundationIds: []
  },
  {
    sourceId: 'finances.extra-debt-payment',
    groupId: 'monthly',
    title: 'Make an extra debt payment',
    description: 'Review your debt plan and record any extra payment you choose to make.',
    cadence: 'Monthly',
    scheduleHint: 'Monthly · Flexible',
    recommendedFrequency: 'monthly',
    iconId: FINANCE_DEBT_REDUCTION_ID,
    primaryFoundationId: FINANCE_DEBT_REDUCTION_ID,
    secondaryFoundationIds: []
  },
  {
    sourceId: 'finances.review-finances',
    groupId: 'monthly',
    title: 'Review your finances',
    description: 'Check in on your spending, savings, and upcoming priorities.',
    cadence: 'Monthly',
    scheduleHint: 'Monthly · Flexible',
    recommendedFrequency: 'monthly',
    iconId: FINANCE_PLANNING_SPENDING_ID,
    primaryFoundationId: FINANCE_PLANNING_SPENDING_ID,
    secondaryFoundationIds: []
  },
  {
    sourceId: 'finances.intentional-giving',
    groupId: 'monthly',
    title: 'Plan intentional giving',
    description: 'Make space to consider the giving that matters to you.',
    cadence: 'Monthly',
    scheduleHint: 'Monthly · Flexible',
    recommendedFrequency: 'monthly',
    iconId: FINANCE_GENEROSITY_ID,
    primaryFoundationId: FINANCE_GENEROSITY_ID,
    secondaryFoundationIds: []
  },
  {
    sourceId: 'finances.long-term-review',
    groupId: 'seasonal',
    title: 'Review your long-term plan',
    description: 'Revisit your longer-term priorities and adjust your plan if needed.',
    cadence: 'Quarterly',
    scheduleHint: 'Quarterly · Flexible',
    recommendedFrequency: 'quarterly',
    iconId: FINANCE_INVESTING_FUTURE_ID,
    primaryFoundationId: FINANCE_INVESTING_FUTURE_ID,
    secondaryFoundationIds: []
  }
];

export const foundationCatalogue: readonly FoundationPreview[] = [
  ...marriageFoundations,
  ...datingFoundations,
  ...parentingFoundations,
  ...friendshipFoundations,
  ...faithPractices,
  ...healthFoundations,
  ...financeFoundations
];

export const goals: GoalPreview[] = [
  {
    id: 'sample-savings',
    title: 'Starter reserve',
    currency: 'USD',
    direction: 'increase',
    startingBalanceMinor: 100000,
    startDate: '2026-10-01',
    targetBalanceMinor: 500000,
    targetDate: '2027-06-30',
    checkIns: [
      { id: 'sample-savings-check-in-1', effectiveDate: '2026-10-08', balanceMinor: 112500 },
      { id: 'sample-savings-check-in-2', effectiveDate: '2026-10-18', balanceMinor: 125000 }
    ],
    correctionHistory: []
  },
  {
    id: 'sample-debt',
    title: 'Debt payoff',
    currency: 'USD',
    direction: 'decrease',
    startingBalanceMinor: 750000,
    startDate: '2026-10-01',
    targetBalanceMinor: 400000,
    targetDate: '2027-12-31',
    checkIns: [
      { id: 'sample-debt-check-in-1', effectiveDate: '2026-10-08', balanceMinor: 700000 },
      { id: 'sample-debt-check-in-2', effectiveDate: '2026-10-18', balanceMinor: 680000 }
    ],
    correctionHistory: []
  }
];

export const rhythms: RhythmPreview[] = [
  {
    id: 'sample-transfer',
    title: 'Monthly savings transfer',
    cadence: 'Monthly · 1st',
    timeLabel: 'Monthly',
    automation: 'external',
    status: 'Not confirmed',
    personIds: ['sample-person-avery'],
    description: 'External setup is only a label; Tend does not verify a transfer or change a balance.'
  }
];

export const todayRhythms: RhythmPreview[] = [
  {
    id: 'sample-pray-together',
    title: 'Pray together',
    cadence: 'Daily',
    timeLabel: 'Morning',
    automation: 'manual',
    status: 'Due today',
    personIds: ['sample-person-avery', 'sample-person-morgan'],
    description: 'Take a quiet moment to pray together and begin the day connected.'
  },
  {
    id: 'sample-connect',
    title: 'Daily connection',
    cadence: 'Daily',
    timeLabel: 'Evening',
    automation: 'manual',
    status: 'Due today',
    personIds: ['sample-person-avery', 'sample-person-morgan'],
    description: 'Set aside a few minutes to share how your day went.',
    completionHistory: [
      { id: 'sample-connect-2026-10-20', effectiveDate: '2026-10-20' },
      { id: 'sample-connect-2026-10-18', effectiveDate: '2026-10-18' },
      { id: 'sample-connect-2026-10-17', effectiveDate: '2026-10-17' }
    ]
  },
  {
    id: 'sample-walk',
    title: 'Take a walk',
    cadence: '3 times a week',
    timeLabel: 'Afternoon',
    automation: 'manual',
    status: 'Due today',
    personIds: ['sample-person-avery', 'sample-person-jordan'],
    description: 'Get outside for a short walk and a little fresh air.'
  }
];
