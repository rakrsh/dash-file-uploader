# AUTO GENERATED FILE - DO NOT EDIT

import typing  # noqa: F401
from typing_extensions import TypedDict, NotRequired, Literal # noqa: F401
from dash.development.base_component import Component, _explicitize_args
try:
    from dash.types import NumberType  # noqa: F401
except ImportError:
    # Backwards compatibility for dash<=4.1.0
    if typing.TYPE_CHECKING:
        raise
    NumberType = typing.Union[  # noqa: F401
        typing.SupportsFloat, typing.SupportsInt, typing.SupportsComplex
    ]

ComponentSingleType = typing.Union[str, int, float, Component, None]
ComponentType = typing.Union[
    ComponentSingleType,
    typing.Sequence[ComponentSingleType],
]


class FileUploader(Component):
    """A FileUploader component.
A secure, resumable file upload component backed by Dash server sessions.

Keyword arguments:

- id (string; required):
    Unique Dash component identifier.

- acceptedFileTypes (list of strings; optional):
    Optional browser filter; omit or pass [] to allow any file type.
    This does not validate server-side content.

- className (string; optional):
    CSS class applied to the uploader root for host-framework
    integration.

- completedFiles (list of dicts; optional):
    Cumulative server-confirmed completed-file references and safe
    metadata.

- csrfHeaderName (string; default ""):
    Optional host-app CSRF request header name.

- csrfToken (string; default ""):
    Optional host-app CSRF token value.

- disabled (boolean; default False):
    Disable file selection and upload controls.

- maxFileSize (number; default 5 * 1024 * 1024 * 1024):
    Maximum file size shown in browser restrictions. The server
    remains authoritative.

- maxFiles (number; default 10):
    Maximum number of files shown in browser restrictions.

- routePrefix (string; default "/_dash_file_uploader"):
    Base URL for the app-scoped upload API.

- uploadEvents (list of dicts; optional):
    Cumulative per-file server-accepted lifecycle events."""
    _children_props: typing.List[str] = []
    _base_nodes = ['children']
    _namespace = 'dash_file_uploader'
    _type = 'FileUploader'


    def __init__(
        self,
        id: typing.Optional[typing.Union[str, dict]] = None,
        disabled: typing.Optional[bool] = None,
        maxFileSize: typing.Optional[NumberType] = None,
        maxFiles: typing.Optional[NumberType] = None,
        acceptedFileTypes: typing.Optional[typing.Sequence[str]] = None,
        routePrefix: typing.Optional[str] = None,
        csrfHeaderName: typing.Optional[str] = None,
        csrfToken: typing.Optional[str] = None,
        className: typing.Optional[str] = None,
        style: typing.Optional[typing.Any] = None,
        uploadEvents: typing.Optional[typing.Sequence[dict]] = None,
        completedFiles: typing.Optional[typing.Sequence[dict]] = None,
        **kwargs
    ):
        self._prop_names = ['id', 'acceptedFileTypes', 'className', 'completedFiles', 'csrfHeaderName', 'csrfToken', 'disabled', 'maxFileSize', 'maxFiles', 'routePrefix', 'style', 'uploadEvents']
        self._valid_wildcard_attributes =            []
        self.available_properties = ['id', 'acceptedFileTypes', 'className', 'completedFiles', 'csrfHeaderName', 'csrfToken', 'disabled', 'maxFileSize', 'maxFiles', 'routePrefix', 'style', 'uploadEvents']
        self.available_wildcard_properties =            []
        _explicit_args = kwargs.pop('_explicit_args')
        _locals = locals()
        _locals.update(kwargs)  # For wildcard attrs and excess named props
        args = {k: _locals[k] for k in _explicit_args}

        for k in ['id']:
            if k not in args:
                raise TypeError(
                    'Required argument `' + k + '` was not specified.')

        super(FileUploader, self).__init__(**args)

setattr(FileUploader, "__init__", _explicitize_args(FileUploader.__init__))
