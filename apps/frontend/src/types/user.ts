import type { SocialLinks } from "./socialLinks";
import type { PrivacySettings } from "./privacySettings";

export type User = {
    id: string;

    nickname: string;

    bio: string;

    avatarUrl?: string;

    createdAt: string;

    socialLinks: SocialLinks;

    privacySettings: PrivacySettings;

    /**
     * Модератор портала — может редактировать/удалять чужие площадки
     * и мероприятия, удалять чужие отзывы. Назначается только через
     * базу данных на сервере (см. DEPLOY.md), через сам сайт этим
     * полем управлять нельзя.
     */
    isAdmin: boolean;

    /** Дополнительные направления упражнений (только свой профиль). */
    showExpanders?: boolean;
    showFreeWeights?: boolean;
    showMachines?: boolean;
    showCardio?: boolean;
    showStretching?: boolean;

    /**
     * Модерационное ограничение — не выбор самого пользователя (для
     * этого есть privacySettings выше), а решение администратора:
     * публикации этого пользователя убраны из общей ленты на
     * Главной. Назначается через раздел "Пользователи" в
     * админ-панели (см. pages/AdminUsers).
     */
    isFeedRestricted: boolean;

    /**
     * Последнее посещение сайта — обновляется на бэкенде при любом
     * запросе с действующим токеном (см. touch_last_seen в
     * app/auth.py), не чаще раза в несколько минут. undefined —
     * пользователь с момента появления этого поля ни разу не заходил
     * с действующим токеном. Используется в разделе "Пользователи"
     * (pages/AdminUsers).
     */
    lastSeenAt?: string;

    /**
     * Создан ли у пользователя ключ восстановления доступа. Приходит
     * только для самого пользователя (currentUser); у остальных —
     * undefined. false — ключа нет (аккаунт создан до появления этой
     * функции): в профиле и настройках предлагается его создать.
     */
    hasRecoveryKey?: boolean;
};