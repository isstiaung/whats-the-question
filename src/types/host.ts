// Types for the host control panel

export type ClueForGrid = {
  id: number;
  value: number | null;
  isDailyDouble: boolean;
  isPlayed: boolean;
  order: number;
};

export type CategoryWithClues = {
  id: number;
  name: string;
  description: string | null;
  order: number;
  clues: ClueForGrid[];
};

export type SubmissionWithPlayer = {
  id: number;
  answerText: string;
  isCorrect: boolean | null;
  submittedAt: string;
  player: {
    id: number;
    name: string;
  };
};

export type PlayerWithScore = {
  id: number;
  name: string;
  score: number;
};
