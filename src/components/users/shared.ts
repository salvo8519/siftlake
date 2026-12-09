export interface UserFormState {
  fullName: string;
  username: string;
  email: string;
  roleCode: string;
  password: string;
  active: boolean;
}

export const EMPTY_FORM: UserFormState = {
  fullName: '',
  username: '',
  email: '',
  roleCode: 'operator',
  password: '',
  active: true,
};
