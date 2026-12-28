from datetime import datetime, timezone
from typing import Optional

from pydantic import field_validator
from sqlmodel import Field, SQLModel

from app.utc import UtcDatetime


def validate_password_strength(value: str) -> str:
    """
    Общие требования к паролю — и для регистрации, и для смены и
    сброса пароля, чтобы правила не разошлись между разными
    эндпоинтами.
    """
    if len(value) < 8:
        raise ValueError("Пароль должен содержать не менее 8 символов")

    # bcrypt (см. hash_password в auth.py) физически не может
    # учитывать пароль длиннее 72 байт — если не проверить здесь,
    # при хешировании упадёт с необработанным исключением вместо
    # понятной ошибки 422.
    if len(value.encode("utf-8")) > 72:
        raise ValueError("Пароль слишком длинный (максимум 72 байта)")

    return value


class UserBase(SQLModel):
    """
    Поля, общие для всех вариантов пользователя:
    и для таблицы в базе, и для данных, которые приходят/уходят по API.
    Вынесены отдельно, чтобы не дублировать одно и то же в трёх местах.

    Ни имени, ни города здесь нет — на портале нигде не используется
    ничего, кроме nickname (см. историю: раньше были name/locality,
    но фронтенд их никогда не показывал, только собирал при
    регистрации и тут же нигде не отображал).
    """

    nickname: str
    bio: str = ""
    avatar_url: Optional[str] = None

    # SocialLinks с фронтенда (types/socialLinks.ts) — вложенный объект,
    # "распрямляем" в отдельные колонки по той же схеме, что и
    # PlaygroundAmenities в models_playground.py.
    social_telegram: Optional[str] = None
    social_vk: Optional[str] = None
    social_whatsapp: Optional[str] = None
    social_signal: Optional[str] = None
    social_instagram: Optional[str] = None
    social_youtube: Optional[str] = None
    social_github: Optional[str] = None
    social_website: Optional[str] = None

    # PrivacySettings с фронтенда (types/privacySettings.ts) — тоже
    # вложенный объект, аналогично распрямляем. Значения по умолчанию
    # совпадают с DEFAULT_PRIVACY_SETTINGS на фронте — всё видно всем.
    diary_visible: bool = True
    achievements_visible: bool = True
    events_visible: bool = True
    subscriptions_visible: bool = True


class User(UserBase, table=True):
    """
    Настоящая таблица в базе данных (table=True).
    password_hash хранит только хеш пароля, никогда не сам пароль.
    """

    id: Optional[int] = Field(default=None, primary_key=True)
    password_hash: str
    created_at: datetime = Field(
        default_factory=lambda: datetime.now(timezone.utc)
    )

    # Модератор портала: может редактировать/удалять чужие площадки
    # и мероприятия, удалять чужие отзывы (см. app/auth.py,
    # ensure_owner_or_admin). Намеренно нет ни в UserCreate, ни в
    # UserUpdate — этим полем нельзя управлять через API вообще,
    # только напрямую в базе (см. DEPLOY.md, "Как назначить
    # администратора"), чтобы никто не мог назначить себя админом
    # через обычный запрос на регистрацию/обновление профиля.
    is_admin: bool = False

    # Модерационное ограничение (раздел "Пользователи" в
    # админ-панели, см. routers/users.py) — в отличие от
    # privacy-настроек выше (diary_visible и т.п.), это не выбор
    # самого пользователя, а решение администратора: если True, все
    # записи этого пользователя убираются из общей ленты на Главной
    # (обе вкладки — "Все записи" и "Подписки"), но не с его
    # собственной страницы дневника — это не удаление контента и не
    # блокировка аккаунта, а именно "не продвигать в общей ленте".
    # Тоже намеренно нет в UserCreate/UserUpdate — управляется только
    # через отдельный admin-эндпоинт.
    is_feed_restricted: bool = False

    # Какие дополнительные направления упражнений предлагать этому
    # пользователю при выборе (см. ExerciseDirection в models_exercise.py).
    show_expanders: bool = False
    show_free_weights: bool = False
    show_machines: bool = False
    show_cardio: bool = False
    show_stretching: bool = False

    # "Последнее посещение сайта" в разделе "Пользователи" — не дата
    # входа в систему (токен живёт 24 часа и не перевыпускается при
    # каждом заходе), а именно последняя активность: обновляется
    # проходом через get_current_user (см. touch_last_seen в auth.py)
    # при любом запросе с валидным токеном, но не чаще раза в
    # несколько минут — чтобы не писать в базу на каждый чих. None —
    # пользователь с момента появления этого поля ни разу не заходил
    # с действующим токеном (например, зарегистрировался и не заходил
    # с другого устройства/после истечения токена). Нет ни в
    # UserCreate, ни в UserUpdate — не управляется через API вообще.
    last_seen_at: Optional[datetime] = None

    # Восстановление доступа (см. app/recovery.py). Хеш ключа
    # восстановления — как и password_hash, никогда не отдаётся
    # клиенту. None — у пользователя ещё нет ключа (аккаунты,
    # созданные до появления этой функции): ему предлагается создать
    # ключ в настройках аккаунта. Нет ни в UserCreate, ни в UserUpdate.
    recovery_key_hash: Optional[str] = None
    recovery_key_created_at: Optional[datetime] = None

    # Версия сессий: зашивается в токен входа (см. create_access_token
    # в auth.py) и при проверке сверяется с этим значением. Смена или
    # сброс пароля увеличивает число, и все ранее выданные токены
    # (в том числе у того, кто мог получить доступ к аккаунту) разом
    # перестают работать — иначе они жили бы до конца своих 24 часов.
    token_version: int = 0


class UserCreate(UserBase):
    """
    Данные, которые ожидаем в теле запроса при регистрации.
    password приходит в открытом виде от клиента (по HTTPS в проде),
    но мы его сразу хешируем и никогда не сохраняем как есть.
    """

    password: str

    @field_validator("nickname")
    @classmethod
    def _validate_nickname(cls, value: str) -> str:
        trimmed = value.strip()

        if len(trimmed) < 2:
            raise ValueError("Nickname должен содержать не менее 2 символов")

        if len(trimmed) > 32:
            raise ValueError("Nickname должен содержать не более 32 символов")

        return trimmed

    @field_validator("password")
    @classmethod
    def _validate_password(cls, value: str) -> str:
        return validate_password_strength(value)


class PasswordChange(SQLModel):
    """Смена пароля из настроек аккаунта: нужен и текущий пароль."""

    current_password: str
    new_password: str

    @field_validator("new_password")
    @classmethod
    def _validate_new_password(cls, value: str) -> str:
        return validate_password_strength(value)


class RecoveryKeyRegenerate(SQLModel):
    """Создание нового ключа восстановления — только по текущему паролю."""

    current_password: str


class AccountDeletion(SQLModel):
    """
    Удаление собственного аккаунта: только по текущему паролю.
    with_owned_content=True — согласие удалить заодно созданные
    пользователем площадки, мероприятия и программы (общий контент
    сообщества); без него при наличии такого контента сервер
    ответит 409 и ничего не удалит.
    """

    password: str
    with_owned_content: bool = False


class AccountRecovery(SQLModel):
    """Сброс забытого пароля по ключу восстановления."""

    nickname: str
    recovery_key: str
    new_password: str

    @field_validator("new_password")
    @classmethod
    def _validate_new_password(cls, value: str) -> str:
        return validate_password_strength(value)


class UserUpdate(SQLModel):
    """
    Все поля необязательны — обновляем только то, что реально
    передано (см. PlaygroundUpdate в models_playground.py — тот же
    подход). Пароль и nickname здесь не меняются: для смены пароля
    и логина в будущем понадобятся отдельные защищённые эндпоинты.
    """

    bio: Optional[str] = None
    avatar_url: Optional[str] = None

    social_telegram: Optional[str] = None
    social_vk: Optional[str] = None
    social_whatsapp: Optional[str] = None
    social_signal: Optional[str] = None
    social_instagram: Optional[str] = None
    social_youtube: Optional[str] = None
    social_github: Optional[str] = None
    social_website: Optional[str] = None

    diary_visible: Optional[bool] = None
    achievements_visible: Optional[bool] = None
    events_visible: Optional[bool] = None
    subscriptions_visible: Optional[bool] = None

    show_expanders: Optional[bool] = None
    show_free_weights: Optional[bool] = None
    show_machines: Optional[bool] = None
    show_cardio: Optional[bool] = None
    show_stretching: Optional[bool] = None


class UserRead(UserBase):
    """
    Данные, которые отдаём клиенту в ответ.
    Обратите внимание: password_hash сюда намеренно не включён —
    он никогда не должен попадать в ответ API.
    """

    id: int
    created_at: UtcDatetime
    # Можно отдавать клиенту (в отличие от записи через API) — так
    # фронтенд знает, показывать ли этому пользователю кнопки
    # модерации на чужом контенте (см. isAdmin в types/user.ts).
    is_admin: bool
    is_feed_restricted: bool
    last_seen_at: Optional[UtcDatetime] = None


class CurrentUserRead(UserRead):
    """
    Профиль самого пользователя (GET/PUT /users/me). В отличие от
    UserRead, которым пользуются и для чужих профилей, содержит то,
    что касается только его аккаунта: есть ли у него ключ восстановления
    (чтобы предложить создать его, если нет). Сам ключ и его хеш
    отсюда никогда не отдаются.
    """

    has_recovery_key: bool

    show_expanders: bool
    show_free_weights: bool
    show_machines: bool
    show_cardio: bool
    show_stretching: bool
