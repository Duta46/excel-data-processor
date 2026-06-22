import React from 'react';
import { CKEditor } from '@ckeditor/ckeditor5-react';
import {
  Alignment,
  Autoformat,
  BlockQuote,
  Bold,
  ClassicEditor,
  Code,
  CodeBlock,
  Essentials,
  FontBackgroundColor,
  FontColor,
  FontFamily,
  FontSize,
  Heading,
  HorizontalLine,
  Image,
  ImageCaption,
  ImageInsert,
  ImageInsertViaUrl,
  ImageResize,
  ImageStyle,
  ImageToolbar,
  ImageUpload,
  Indent,
  Italic,
  Link,
  List,
  ListProperties,
  Paragraph,
  PasteFromOffice,
  RemoveFormat,
  Strikethrough,
  Table,
  TableCellProperties,
  TableProperties,
  TableToolbar,
  TodoList,
  Underline,
} from 'ckeditor5';
import 'ckeditor5/ckeditor5.css';

interface RichTextEditorProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  minHeight?: number;
  editorId?: string;
}

class ArticleImageUploadAdapter {
  loader: { file: Promise<File> };

  xhr: globalThis.XMLHttpRequest | null;

  constructor(loader: { file: Promise<File> }) {
    this.loader = loader;
    this.xhr = null;
  }

  async upload() {
    const file = await this.loader.file;

    return new Promise<{ default: string }>((resolve, reject) => {
      const xhr = new globalThis.XMLHttpRequest();
      this.xhr = xhr;

      xhr.open('POST', '/api/admin/articles/upload-image', true);
      xhr.withCredentials = true;
      xhr.responseType = 'json';

      xhr.addEventListener('error', () => reject('Upload gambar gagal.'));
      xhr.addEventListener('abort', () => reject('Upload gambar dibatalkan.'));
      xhr.addEventListener('load', () => {
        const response = xhr.response;

        if (xhr.status < 200 || xhr.status >= 300 || !response?.url) {
          reject(response?.error || 'Upload gambar gagal.');
          return;
        }

        resolve({
          default: response.url,
        });
      });

      if (xhr.upload) {
        xhr.upload.addEventListener('progress', event => {
          if (!event.lengthComputable) return;
          const loaderWithProgress = this.loader as {
            uploaded?: number;
            uploadTotal?: number;
          };
          loaderWithProgress.uploadTotal = event.total;
          loaderWithProgress.uploaded = event.loaded;
        });
      }

      const formData = new FormData();
      formData.append('upload', file);
      xhr.send(formData);
    });
  }

  abort() {
    this.xhr?.abort();
  }
}

function articleImageUploadPlugin(editor: {
  plugins: {
    get: (name: string) => { createUploadAdapter?: (loader: { file: Promise<File> }) => unknown };
  };
}) {
  const fileRepository = editor.plugins.get('FileRepository');
  fileRepository.createUploadAdapter = (loader: { file: Promise<File> }) =>
    new ArticleImageUploadAdapter(loader);
}

const editorConfig = {
  licenseKey: 'GPL',
  extraPlugins: [articleImageUploadPlugin],
  plugins: [
    Alignment,
    Autoformat,
    BlockQuote,
    Bold,
    Code,
    CodeBlock,
    Essentials,
    FontBackgroundColor,
    FontColor,
    FontFamily,
    FontSize,
    Heading,
    HorizontalLine,
    Image,
    ImageCaption,
    ImageInsert,
    ImageInsertViaUrl,
    ImageResize,
    ImageStyle,
    ImageToolbar,
    ImageUpload,
    Indent,
    Italic,
    Link,
    List,
    ListProperties,
    Paragraph,
    PasteFromOffice,
    RemoveFormat,
    Strikethrough,
    Table,
    TableCellProperties,
    TableProperties,
    TableToolbar,
    TodoList,
    Underline,
  ],
  toolbar: {
    items: [
      'undo',
      'redo',
      '|',
      'heading',
      '|',
      'fontSize',
      'fontFamily',
      'fontColor',
      'fontBackgroundColor',
      '|',
      'bold',
      'italic',
      'underline',
      'strikethrough',
      'code',
      'removeFormat',
      '|',
      'alignment',
      '|',
      'bulletedList',
      'numberedList',
      'todoList',
      'outdent',
      'indent',
      '|',
      'link',
      'insertImage',
      'insertTable',
      'blockQuote',
      'codeBlock',
      'horizontalLine',
    ],
    shouldNotGroupWhenFull: true,
  },
  heading: {
    options: [
      { model: 'paragraph', title: 'Paragraf', class: 'ck-heading_paragraph' },
      { model: 'heading1', view: 'h1', title: 'Heading 1', class: 'ck-heading_heading1' },
      { model: 'heading2', view: 'h2', title: 'Heading 2', class: 'ck-heading_heading2' },
      { model: 'heading3', view: 'h3', title: 'Heading 3', class: 'ck-heading_heading3' },
    ],
  },
  fontSize: {
    options: [12, 14, 'default', 18, 20, 24, 28],
    supportAllValues: true,
  },
  fontFamily: {
    options: [
      'default',
      'Inter, sans-serif',
      'Arial, Helvetica, sans-serif',
      'Georgia, serif',
      'Courier New, Courier, monospace',
    ],
    supportAllValues: true,
  },
  list: {
    properties: {
      styles: true,
      startIndex: true,
      reversed: true,
    },
  },
  link: {
    addTargetToExternalLinks: true,
    defaultProtocol: 'https://',
  },
  image: {
    toolbar: [
      'imageTextAlternative',
      'toggleImageCaption',
      '|',
      'imageStyle:inline',
      'imageStyle:block',
      'imageStyle:side',
      '|',
      'resizeImage',
    ],
    resizeUnit: '%',
  },
  table: {
    contentToolbar: [
      'tableColumn',
      'tableRow',
      'mergeTableCells',
      'tableProperties',
      'tableCellProperties',
    ],
  },
} as const;

const RichTextEditor: React.FC<RichTextEditorProps> = ({
  value,
  onChange,
  placeholder = 'Tulis isi artikel...',
  minHeight = 460,
  editorId,
}) => {
  return (
    <div
      className="app-rich-editor"
      style={{ ['--editor-min-height' as string]: `${minHeight}px` }}
    >
      <CKEditor
        id={editorId}
        editor={ClassicEditor}
        data={value}
        config={{
          ...editorConfig,
          placeholder,
        }}
        onChange={(_, editor) => {
          onChange(editor.getData());
        }}
      />
    </div>
  );
};

export default RichTextEditor;
