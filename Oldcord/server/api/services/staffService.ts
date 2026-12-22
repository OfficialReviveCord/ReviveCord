import { prisma } from '../../prisma.ts';
import { StaffPrivilegeLevel } from '../../types/staff.ts';

async function getFirstAccountId(): Promise<string | null> {
  const firstAccount = await prisma.user.findFirst({
    where: { OR: [{ bot: false }, { bot: null }] },
    orderBy: [{ created_at: 'asc' }, { id: 'asc' }],
    select: { id: true },
  });

  return firstAccount?.id ?? null;
}

export const StaffService = {
  async ensureFirstAccountOwner(userId: string): Promise<boolean> {
    if ((await getFirstAccountId()) !== userId) return false;

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { flags: true },
    });

    if (!user) throw new Error('First account no longer exists while assigning owner access');

    await prisma.$transaction([
      prisma.staff.upsert({
        where: { user_id: userId },
        create: {
          user_id: userId,
          privilege: StaffPrivilegeLevel.OWNER,
        },
        update: {
          privilege: StaffPrivilegeLevel.OWNER,
        },
      }),
      prisma.user.update({
        where: { id: userId },
        data: { flags: (user.flags ?? 0) | 1 },
      }),
    ]);

    return true;
  },
};
