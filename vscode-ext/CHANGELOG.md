# Change Log

All notable changes to the "jhon-syntax-highlight" extension will be documented in this file.

Check [Keep a Changelog](http://keepachangelog.com/) for recommendations on how to structure this file.

## [Unreleased]

## [2.1.2]

- Fixed: Format Document / Format Selection no longer drops `//` and `/* */` comments (the inline-short layout enabled by the default `jhon.format.maxInlineWidth` was discarding them; containers that hold comments now expand one item per line)
- Fixed: a comment placed between a key and `=` was duplicated or could comment out the value after formatting
- Fixed: "Format to One Line" now keeps comments placed before a property, between a key and `=`, and at the end of the file

## [2.1.1]

- Initial release