import { UserRepository, UserUpdate } from "../repository/user-repository";

const repository = new UserRepository();

export const createUser = async (email: string) => {
    return repository.createUser({ email });
};

export const setVerified = async (userId: string) => {
    return repository.updateUserFromId(userId, { emailVerified: new Date() });
};

export const updateUserFromId = async (userId: string, userUpdate: UserUpdate) => {
    return repository.updateUserFromId(userId, userUpdate);
};

export const deleteUserFromId = async (userId: string) => {
    return repository.deleteUser({ id: userId });
};

export const deleteVerificationTokens = async (email: string) => {
    return repository.deleteVerificationTokens(email);
};

export const getUserFromId = async (userId: string) => {
    return repository.fetchUser({ id: userId });
};

export const getUserFromEmail = async (email: string) => {
    return repository.fetchUser({ email });
};

export const getUserSettings = async (userId: string) => {
    return repository.fetchUserSettings(userId);
};

export const getStripeCustomerId = async (userId: string) => {
    const result = await repository.fetchStripeCustomerId(userId);
    return result?.stripeCustomerId ?? null;
};

export const getUserForExport = async (userId: string) => {
    return repository.fetchUserForExport(userId);
};

export const searchUsers = async (term: string, limit: number, cursor?: number) => {
    return repository.searchUsers(term, limit, cursor);
};

export const countUsers = async () => {
    return repository.countAll();
};

export const countUsersByLanguage = async () => {
    return repository.countByLanguage();
};


