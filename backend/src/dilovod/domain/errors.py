"""Errors caused by what the person entered or uploaded; their message is shown as is."""


class InputError(ValueError):
    """Wrong input: the message (Ukrainian) tells the person what to fix."""


class ForbiddenError(PermissionError):
    """The person is signed in but may not do this; the message is shown as is."""


class ConflictError(Exception):
    """Someone else changed (or removed) the thing while the person was looking at it (1.5).

    The message (Ukrainian) says what happened; ``changed_by`` is who did it, when known;
    ``gone``: it is not there any more, so «Оновити» would only take away what was typed.
    """

    def __init__(self, message: str, changed_by: str | None = None, *, gone: bool = False):
        super().__init__(message)
        self.changed_by = changed_by
        self.gone = gone
