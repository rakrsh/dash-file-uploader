Component props
===============

Generated from the Dash component metadata during the build.

.. list-table::
   :header-rows: 1
   :widths: 18 22 60

   * - Property
     - Type
     - Description
   * - ``id``
     - ``string``
     - Unique Dash component identifier.
   * - ``disabled``
     - ``bool``
     - Disable file selection and upload controls.
   * - ``maxFileSize``
     - ``number``
     - Maximum file size shown in browser restrictions. The server remains authoritative.
   * - ``maxFiles``
     - ``number``
     - Maximum number of files shown in browser restrictions.
   * - ``acceptedFileTypes``
     - ``arrayOf``
     - Optional browser filter; omit or pass [] to allow any file type. This does not validate server-side content.
   * - ``routePrefix``
     - ``string``
     - Base URL for the app-scoped upload API.
   * - ``csrfHeaderName``
     - ``string``
     - Optional host-app CSRF request header name.
   * - ``csrfToken``
     - ``string``
     - Optional host-app CSRF token value.
   * - ``className``
     - ``string``
     - CSS class applied to the uploader root for host-framework integration.
   * - ``style``
     - ``object``
     - Inline styles applied to the uploader root, including CSS custom properties.
   * - ``uploadEvents``
     - ``arrayOf``
     - Cumulative per-file server-accepted lifecycle events.
   * - ``completedFiles``
     - ``arrayOf``
     - Cumulative server-confirmed completed-file references and safe metadata.
