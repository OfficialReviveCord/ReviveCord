export interface AccountRegisterPayload {
    email?: string | null;
    username: string;
    password: string;
    invite?: string;
};