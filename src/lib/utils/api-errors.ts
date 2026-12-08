export class AppError extends Error {
    /**
     * Stable identifier a client can branch on instead of the English message
     * (e.g. `INSUFFICIENT_TICKETS`). Optional: most errors are shown as-is.
     */
    public code?: string;

    constructor(public statusCode: number, public message: string, code?: string) {
        super(message);
        this.code = code;
        Object.setPrototypeOf(this, AppError.prototype);
    }
}
export class NotFoundError extends AppError {
    constructor(message = "Not found") {
        super(404, message);
    }
}
export class ProjectNotFoundError extends NotFoundError {
    constructor() {
        super("Project not found");
    }
}
export class UserNotFoundError extends NotFoundError {
    constructor() {
        super("User not found");
    }
}
export class ForbiddenError extends AppError {
    constructor(message = "Access denied") {
        super(403, message);
    }
}
export class BodyFieldError extends AppError {
    constructor(message = "One or more body fields are missing and/or invalid") {
        super(422, message);
    }
}
export class UnauthorizedError extends AppError {
    constructor(message = "Authentication required") {
        super(401, message);
    }
}
export class PaymentRequiredError extends AppError {
    constructor(message = "Cloud subscription required") {
        super(402, message);
    }
}
export class MissingBodyError extends AppError {
    constructor(message = "Missing body") {
        super(400, message);
    }
}
export class ConflictError extends AppError {
    constructor(message = "Resource already exists") {
        super(409, message);
    }
}
export class TooManyRequestsError extends AppError {
    constructor(message = "Too many requests") {
        super(429, message);
    }
}
export class InternalServerError extends AppError {
    constructor(message = "Internal server error") {
        super(500, message);
    }
}
export class StorageQuotaExceededError extends AppError {
    constructor(message = "Storage limit reached") {
        super(507, message);
    }
}
export class InsufficientTicketsError extends AppError {
    constructor(message = "Not enough tickets") {
        super(409, message, "INSUFFICIENT_TICKETS");
    }
}
