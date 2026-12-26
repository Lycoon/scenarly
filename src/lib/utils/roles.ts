import { ProjectRole } from "../../generated/client/browser";

const ROLES: Record<ProjectRole, number> = {
    // Viewers can only view project
    VIEWER: 0,
    // Editors can edit the project
    EDITOR: 50,
    // Admins can invite and kick members from the project
    ADMIN: 75,
    // Owners can delete the project
    OWNER: 100,
};

export function roleLevel(role: ProjectRole): number {
    return ROLES[role] ?? 0;
}

export function hasRoleOrGreater(userRole: ProjectRole, requiredRole: ProjectRole): boolean {
    return roleLevel(userRole) >= roleLevel(requiredRole);
}

export function hasRoleGreaterThan(userRole: ProjectRole, otherRole: ProjectRole): boolean {
    return roleLevel(userRole) > roleLevel(otherRole);
}

export function isValid(role: unknown): boolean {
    if (typeof role === "string") return Object.hasOwn(ROLES, role);
    return false;
}
