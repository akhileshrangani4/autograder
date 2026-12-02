import { Schema } from "effect";

// Every way a request can be refused, each with the HTTP status the API answers with.

/** The API cannot reach its database right now. */
export class DatabaseUnavailable extends Schema.TaggedError<DatabaseUnavailable>()(
  "DatabaseUnavailable",
  {},
  { httpApiStatus: 503 },
) {}

/** The request has no teacher token, or one that matches no teacher. */
export class Unauthorized extends Schema.TaggedError<Unauthorized>()(
  "Unauthorized",
  {},
  { httpApiStatus: 401 },
) {}

/** No assignment with that id belongs to this teacher. */
export class AssignmentNotFound extends Schema.TaggedError<AssignmentNotFound>()(
  "AssignmentNotFound",
  {},
  { httpApiStatus: 404 },
) {}

/** No class list with that id belongs to this teacher. */
export class ClassListNotFound extends Schema.TaggedError<ClassListNotFound>()(
  "ClassListNotFound",
  {},
  { httpApiStatus: 404 },
) {}

/** The AI could not write the problems this time. Asking again may work. */
export class WritingFailed extends Schema.TaggedError<WritingFailed>()(
  "WritingFailed",
  {},
  { httpApiStatus: 502 },
) {}

/** This address has asked the AI to write too often in the last hour. */
export class TooManyRequests extends Schema.TaggedError<TooManyRequests>()(
  "TooManyRequests",
  {},
  { httpApiStatus: 429 },
) {}

/** No student with that id is in this assignment. */
export class StudentNotFound extends Schema.TaggedError<StudentNotFound>()(
  "StudentNotFound",
  {},
  { httpApiStatus: 404 },
) {}

/** The assignment already has a join code. Publishing happens once. */
export class AlreadyPublished extends Schema.TaggedError<AlreadyPublished>()(
  "AlreadyPublished",
  {},
  { httpApiStatus: 409 },
) {}

/** No published assignment has that join code. */
export class JoinCodeNotFound extends Schema.TaggedError<JoinCodeNotFound>()(
  "JoinCodeNotFound",
  {},
  { httpApiStatus: 404 },
) {}

/** The assignment uses a class list and this name is not on it. */
export class NotOnList extends Schema.TaggedError<NotOnList>()(
  "NotOnList",
  {},
  { httpApiStatus: 403 },
) {}

/** Someone already joined with this name. The student must confirm it is them to continue. */
export class NameInUse extends Schema.TaggedError<NameInUse>()(
  "NameInUse",
  {},
  { httpApiStatus: 409 },
) {}

/** The assignment already has as many students as it allows. */
export class ClassFull extends Schema.TaggedError<ClassFull>()(
  "ClassFull",
  {},
  { httpApiStatus: 409 },
) {}

/** The student's assignment has no problem with that id. */
export class ProblemNotFound extends Schema.TaggedError<ProblemNotFound>()(
  "ProblemNotFound",
  {},
  { httpApiStatus: 404 },
) {}

/** No submission with that id in this teacher's assignment. */
export class SubmissionNotFound extends Schema.TaggedError<SubmissionNotFound>()(
  "SubmissionNotFound",
  {},
  { httpApiStatus: 404 },
) {}

/** The score is more than the problem is worth. */
export class ScoreTooHigh extends Schema.TaggedError<ScoreTooHigh>()(
  "ScoreTooHigh",
  {},
  { httpApiStatus: 400 },
) {}

/** A blank submission has no whiteboard for the model to read. */
export class NothingToGrade extends Schema.TaggedError<NothingToGrade>()(
  "NothingToGrade",
  {},
  { httpApiStatus: 409 },
) {}

/** The upload is not a PNG image. */
export class InvalidImage extends Schema.TaggedError<InvalidImage>()(
  "InvalidImage",
  {},
  { httpApiStatus: 400 },
) {}

/** A student has already submitted work, so the problems and rubrics can no longer change. */
export class AssignmentLocked extends Schema.TaggedError<AssignmentLocked>()(
  "AssignmentLocked",
  {},
  { httpApiStatus: 409 },
) {}
