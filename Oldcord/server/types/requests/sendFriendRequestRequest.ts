import { z } from 'zod';

const blankToUndefined = (v: unknown) => (v === '' || v === null ? undefined : v);

const normalizeFriendTag = (value: unknown) => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value;

  const body = { ...value } as Record<string, unknown>;
  const emailTag =
    typeof body.email === 'string' ? /^(.+)#(\d{1,4})$/.exec(body.email.trim()) : null;
  const usernameTag =
    typeof body.username === 'string' ? /^(.+)#(\d{1,4})$/.exec(body.username.trim()) : null;
  const tag = emailTag ?? usernameTag;

  if (!tag) return value;

  body.username = tag[1].trim();
  if (emailTag || body.discriminator === undefined || body.discriminator === null) {
    body.discriminator = tag[2];
  }
  if (emailTag) delete body.email;

  return body;
};

export const SendFriendRequestRequest = z.preprocess(
  normalizeFriendTag,
  z
    .object({
      email: z.preprocess(
        blankToUndefined,
        z
          .string({ error: 'Must be a string.' })
          .trim()
          .max(64, 'Must be under 64 characters')
          .optional(),
      ),
      username: z.preprocess(
        blankToUndefined,
        z
          .string({ error: 'Must be a string.' })
          .trim()
          .min(1)
          .max(64, 'Must be under 64 characters')
          .optional(),
      ),
      discriminator: z.preprocess(
        (v) => (typeof v === 'number' ? v.toString() : blankToUndefined(v)),
        z
          .string({ error: 'A valid discriminator is required.' })
          .regex(/^\d{1,4}$/, 'A valid discriminator is required.')
          .refine((d) => parseInt(d, 10) >= 1, 'A valid discriminator is required.')
          .transform((d) => d.padStart(4, '0'))
          .optional(),
      ),
    })
    .superRefine((body, ctx) => {
      if (!body.email && !(body.username && body.discriminator)) {
        ctx.addIssue({
          code: 'custom',
          message: 'A username and discriminator combo is required.',
          path: ['message'],
        });
      }
    }),
);

export type SendFriendRequestRequest = z.infer<typeof SendFriendRequestRequest>;
